import type { Request } from 'express'
import type { ImportJobStatus } from '@prisma/client'
import { logger } from '../../config/logger.js'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { prisma } from '../../database/prisma.client.js'
import { importJobRepository } from '../../repositories/importJob.repository.js'
import { storedFileRepository } from '../../repositories/storedFile.repository.js'
import { ConflictError, NotFoundError, ValidationAppError } from '../../shared/exceptions/AppError.js'
import { logCommonAudit } from '../../shared/audit/auditCommon.js'
import { paginatedResult } from '../../shared/utils/index.js'
import {
  IMPORT_MIME_TYPES,
  fileUploadService,
} from '../common/fileUpload.service.js'
import { logActivity } from '../common/activity/activityLog.service.js'
import { getJobQueue } from '../common/queue/index.js'
import { JOB_TYPES } from '../common/queue/jobQueue.js'
import { scanUploadedBuffer } from '../common/virusScan.js'
import { localStorageProvider } from '../common/storage/localStorageProvider.js'
import type {
  CreateCashMasterBody,
  CreateCashSecondarySiteBody,
  CreateCashSiteBody,
  ListImportJobRowsQuery,
  ListImportJobsQuery,
  ResolveMastersBody,
  RetryImportJobBody,
} from '../../validators/cashEntryImport.validator.js'
import { CASH_ENTRY_IMPORT_MODULE, CASH_ENTRY_IMPORT_RESOURCE, EMPTY_UNRESOLVED_MASTERS, type UnresolvedMastersBundle } from './types.js'
import {
  createEmployee,
  createSite,
  createVendor,
  createInvestor,
  upsertEmployeeAlias,
  upsertSiteAlias,
  upsertVendorAlias,
  validateActiveEmployee,
  validateActiveSite,
  validateActiveVendor,
} from './masterResolve.js'
import { validateActiveInvestor } from '../bankEntryImport/investorResolve.js'
import { parseInvestorAliasMap } from '../bankEntryImport/investorResolve.js'
import {
  createSecondarySite,
  upsertSecondarySiteAlias,
  validateActiveSecondarySite,
} from './secondarySiteResolve.js'
import { mapCashImportJobDto } from './jobDto.js'
import { buildCashCombinedImportLogFromRows } from './report.js'
import {
  shouldUseFailedOnlyRetry,
  uniquePositiveInts,
  withRetryExcelRows,
  withoutRetryExcelRows,
} from '../common/import/retryFailedOnly.js'

function parseUnresolvedMasters(raw: unknown): UnresolvedMastersBundle {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_UNRESOLVED_MASTERS }
  const o = raw as Partial<UnresolvedMastersBundle>
  return {
    sites: Array.isArray(o.sites) ? o.sites : [],
    secondarySites: Array.isArray(o.secondarySites) ? o.secondarySites : [],
    vendors: Array.isArray(o.vendors) ? o.vendors : [],
    employees: Array.isArray(o.employees) ? o.employees : [],
    investors: Array.isArray(o.investors) ? o.investors : [],
  }
}

function removeMapped(
  bundle: UnresolvedMastersBundle,
  mappedSites: Set<string>,
  mappedSecondarySites: Set<string>,
  mappedVendors: Set<string>,
  mappedEmployees: Set<string>,
  mappedInvestors: Set<string> = new Set(),
): UnresolvedMastersBundle {
  return {
    sites: bundle.sites.filter((s) => !mappedSites.has(s.alias.trim().toLowerCase())),
    secondarySites: bundle.secondarySites.filter(
      (s) => !mappedSecondarySites.has(s.alias.trim().toLowerCase()),
    ),
    vendors: bundle.vendors.filter((v) => !mappedVendors.has(v.alias.trim().toLowerCase())),
    employees: bundle.employees.filter((e) => !mappedEmployees.has(e.alias.trim().toLowerCase())),
    investors: (bundle.investors ?? []).filter(
      (i) => !mappedInvestors.has(i.alias.trim().toLowerCase()),
    ),
  }
}

function hasUnresolved(bundle: UnresolvedMastersBundle): boolean {
  return (
    bundle.sites.length > 0 ||
    bundle.secondarySites.length > 0 ||
    bundle.vendors.length > 0 ||
    bundle.employees.length > 0 ||
    (bundle.investors?.length ?? 0) > 0
  )
}

function unresolvedCount(bundle: UnresolvedMastersBundle): number {
  return (
    bundle.sites.length +
    bundle.secondarySites.length +
    bundle.vendors.length +
    bundle.employees.length +
    (bundle.investors?.length ?? 0)
  )
}

export class CashEntryImportService {
  async upload(req: Request) {
    if (!req.file) {
      throw new ValidationAppError('File is required', [
        { field: 'file', message: 'File is required' },
      ])
    }

    const fileInput = {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
      buffer: req.file.buffer,
    }

    try {
      fileUploadService.validateFile(fileInput, IMPORT_MIME_TYPES)
      await scanUploadedBuffer(req.file.buffer, {
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        sizeBytes: req.file.size,
      })
    } catch (err) {
      logger.warn({ err }, 'Cash entry import upload validation failed')
      await logCommonAudit(req, AuditAction.FILES_UPLOAD_FAILED, 'ImportJob', undefined, {
        resource: CASH_ENTRY_IMPORT_RESOURCE,
        reason: err instanceof Error ? err.message : 'upload_validation_failed',
      })
      throw err
    }

    const stored = await fileUploadService.upload(fileInput, req, CASH_ENTRY_IMPORT_MODULE)

    const job = await importJobRepository.create({
      resource: CASH_ENTRY_IMPORT_RESOURCE,
      status: 'queued',
      fileName: stored.originalName,
      file: { connect: { id: stored.id } },
      createdBy: req.user?.id ? { connect: { id: req.user.id } } : undefined,
    })

    getJobQueue().enqueue(JOB_TYPES.IMPORT_PROCESS, {
      jobId: job.id,
      resource: CASH_ENTRY_IMPORT_RESOURCE,
    })

    logger.info(
      { jobId: job.id, fileId: stored.id, fileName: stored.originalName },
      'Cash entry import upload accepted and queued',
    )

    await logCommonAudit(req, AuditAction.IMPORT_CREATE, 'ImportJob', job.id, {
      resource: CASH_ENTRY_IMPORT_RESOURCE,
      fileName: stored.originalName,
      status: 'queued',
    })
    await logActivity({
      req,
      category: 'user',
      action: 'import.cash_entries.upload',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: job.id,
      message: `Queued cash entry import ${stored.originalName}`,
    })

    const full = await importJobRepository.findById(job.id)
    return mapCashImportJobDto(full!)
  }

  async getJob(jobId: string, userId: string) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== CASH_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    return mapCashImportJobDto(job)
  }

  async listJobs(userId: string, query: ListImportJobsQuery) {
    const statuses = query.status as ImportJobStatus[] | undefined
    const skip = (query.page - 1) * query.limit
    const [rows, total] = await importJobRepository.listForUser(
      userId,
      skip,
      query.limit,
      CASH_ENTRY_IMPORT_RESOURCE,
      statuses,
    )
    return paginatedResult(
      rows.map((r) => mapCashImportJobDto(r)),
      query.page,
      query.limit,
      total,
    )
  }

  async listRows(jobId: string, userId: string, query: ListImportJobRowsQuery) {
    await this.getJob(jobId, userId)
    const skip = (query.page - 1) * query.limit
    const statusFilter = query.status
      ? ([query.status] as Array<'success' | 'skipped' | 'failed'>)
      : undefined
    const [rows, total] = await importJobRepository.listRows(
      jobId,
      skip,
      query.limit,
      statusFilter,
    )
    return paginatedResult(
      rows.map((r) => ({
        id: r.id,
        excelRow: r.excelRow,
        status: r.status,
        reason: r.reason,
        field: r.field,
        createdEntryId: r.createdEntryId,
        raw: r.raw,
        createdAt: r.createdAt.toISOString(),
      })),
      query.page,
      query.limit,
      total,
    )
  }

  async getUnresolvedMasters(jobId: string, userId: string) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== CASH_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    return {
      jobId,
      status: job.status,
      unresolvedMasters: parseUnresolvedMasters(job.unresolvedMasters),
    }
  }

  async resolveMasters(jobId: string, userId: string, body: ResolveMastersBody, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== CASH_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    if (job.status !== 'needs_master_mapping') {
      throw new ConflictError('Job is not waiting for master mapping', { status: job.status })
    }

    const mappedSites = new Set<string>()
    const mappedSecondarySites = new Set<string>()
    const mappedVendors = new Set<string>()
    const mappedEmployees = new Set<string>()
    const mappedInvestors = new Set<string>()

    for (const m of body.siteMappings ?? []) {
      await validateActiveSite(m.siteId)
      await upsertSiteAlias(m.alias, m.siteId)
      mappedSites.add(m.alias.trim().toLowerCase())
    }
    for (const m of body.secondarySiteMappings ?? []) {
      await validateActiveSecondarySite(m.secondarySiteId)
      await upsertSecondarySiteAlias(m.alias, m.secondarySiteId)
      mappedSecondarySites.add(m.alias.trim().toLowerCase())
    }
    for (const m of body.vendorMappings ?? []) {
      await validateActiveVendor(m.vendorId)
      await upsertVendorAlias(m.alias, m.vendorId)
      mappedVendors.add(m.alias.trim().toLowerCase())
    }
    for (const m of body.employeeMappings ?? []) {
      await validateActiveEmployee(m.employeeId)
      await upsertEmployeeAlias(m.alias, m.employeeId)
      mappedEmployees.add(m.alias.trim().toLowerCase())
    }

    const mapping =
      job.mapping && typeof job.mapping === 'object'
        ? { ...(job.mapping as Record<string, unknown>) }
        : {}
    const existingInvestors = parseInvestorAliasMap(mapping)
    for (const m of body.investorMappings ?? []) {
      await validateActiveInvestor(m.investorId)
      existingInvestors[m.alias.trim().toLowerCase()] = m.investorId
      mappedInvestors.add(m.alias.trim().toLowerCase())
    }

    const current = parseUnresolvedMasters(job.unresolvedMasters)
    const remaining = removeMapped(
      current,
      mappedSites,
      mappedSecondarySites,
      mappedVendors,
      mappedEmployees,
      mappedInvestors,
    )

    await importJobRepository.update(jobId, {
      mapping: {
        ...mapping,
        investorAliases: existingInvestors,
      } as object,
      unresolvedMasters: remaining as object,
      lastError: hasUnresolved(remaining)
        ? `${unresolvedCount(remaining)} master value(s) still need mapping`
        : null,
    })

    await logActivity({
      req,
      category: 'user',
      action: 'import.cash_entries.resolve_masters',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Resolved cash import master mappings for job ${jobId}`,
    })

    return this.getUnresolvedMasters(jobId, userId)
  }

  async resume(jobId: string, userId: string, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== CASH_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    if (job.status !== 'needs_master_mapping') {
      throw new ConflictError('Job cannot be resumed in current status', { status: job.status })
    }

    const remaining = parseUnresolvedMasters(job.unresolvedMasters)
    if (hasUnresolved(remaining)) {
      throw new ValidationAppError('Unresolved master values remain', [
        {
          field: 'mappings',
          message:
            'Map all Site, Secondary Site, Vendor, Employee, and Investor aliases before resume',
        },
      ])
    }

    await importJobRepository.update(jobId, {
      status: 'queued',
      lastError: null,
      completedAt: null,
    })

    getJobQueue().enqueue(JOB_TYPES.IMPORT_PROCESS, {
      jobId,
      resource: CASH_ENTRY_IMPORT_RESOURCE,
      resume: true,
    })

    await logActivity({
      req,
      category: 'user',
      action: 'import.cash_entries.resume',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Resumed cash entry import ${jobId}`,
    })

    const full = await importJobRepository.findById(jobId)
    return mapCashImportJobDto(full!)
  }

  async createSiteMaster(body: CreateCashSiteBody) {
    const site = await createSite(body.name, body.parentSiteId ?? null)
    return {
      id: site.id,
      name: site.name,
      status: site.status,
      parentSiteId: 'parentSiteId' in site ? (site.parentSiteId ?? null) : null,
    }
  }

  async createSecondarySiteMaster(body: CreateCashSecondarySiteBody) {
    const row = await createSecondarySite(body.name, body.siteId)
    return { id: row.id, name: row.name, status: row.status, siteId: body.siteId }
  }

  async createVendorMaster(body: CreateCashMasterBody) {
    const vendor = await createVendor(body.name)
    return { id: vendor.id, name: vendor.name, status: vendor.status }
  }

  async createInvestorMaster(body: CreateCashMasterBody) {
    const investor = await createInvestor(body.name)
    return { id: investor.id, name: investor.name, status: investor.status }
  }

  /** Fresh Vendor List master only (not Agency). Used by Cash import Map masters. */
  async listVendorsForMapping() {
    return prisma.vendor.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true, status: true },
      orderBy: { name: 'asc' },
    })
  }

  async createEmployeeMaster(body: CreateCashMasterBody) {
    const employee = await createEmployee(body.name)
    return { id: employee.id, name: employee.name, status: employee.status }
  }

  async cancel(jobId: string, userId: string, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== CASH_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    if (!['queued', 'processing', 'needs_master_mapping'].includes(job.status)) {
      throw new ConflictError('Import job cannot be cancelled in current status', {
        status: job.status,
      })
    }
    const updated = await importJobRepository.update(jobId, {
      status: 'cancelled',
      completedAt: new Date(),
      lastError: 'Cancelled by user',
    })
    logger.info({ jobId }, 'Cash entry import cancelled')
    await logActivity({
      req,
      category: 'user',
      action: 'import.cash_entries.cancel',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Cancelled cash entry import ${jobId}`,
    })
    return mapCashImportJobDto({ ...job, ...updated })
  }

  async retry(jobId: string, userId: string, body: RetryImportJobBody, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== CASH_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    if (!['failed', 'partial', 'cancelled'].includes(job.status)) {
      throw new ConflictError('Import job cannot be retried in current status', {
        status: job.status,
      })
    }

    const failedExcelRows = shouldUseFailedOnlyRetry(job.status, body.mode)
      ? uniquePositiveInts(
          (await importJobRepository.listFailedExcelRows(jobId)).map((r) => r.excelRow),
        )
      : []
    const failedOnly = failedExcelRows.length > 0
    const retryMode = failedOnly ? 'failed_only' : 'full'

    if (failedOnly) {
      await importJobRepository.deleteRowsForExcelRows(jobId, failedExcelRows)
    } else {
      await importJobRepository.deleteAllRows(jobId)
    }

    const mapping = failedOnly
      ? withRetryExcelRows(job.mapping, failedExcelRows)
      : withoutRetryExcelRows(job.mapping)

    const updated = await importJobRepository.update(jobId, {
      status: 'queued',
      ...(failedOnly
        ? { failedCount: 0 }
        : {
            processedRows: 0,
            successCount: 0,
            failedCount: 0,
            skippedCount: 0,
            percent: 0,
            startedAt: null,
          }),
      mapping: mapping as object,
      lastError: null,
      completedAt: null,
      unresolvedMasters: EMPTY_UNRESOLVED_MASTERS as object,
    })

    getJobQueue().enqueue(JOB_TYPES.IMPORT_PROCESS, {
      jobId,
      resource: CASH_ENTRY_IMPORT_RESOURCE,
      retry: true,
      mode: retryMode,
      ...(failedOnly ? { retryExcelRows: failedExcelRows } : {}),
    })

    logger.info({ jobId, mode: retryMode, retryExcelRows: failedExcelRows }, 'Cash entry import retry queued')
    await logActivity({
      req,
      category: 'user',
      action: 'import.cash_entries.retry',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Retry cash entry import ${jobId} (${retryMode})`,
    })

    const full = await importJobRepository.findById(jobId)
    return mapCashImportJobDto(full ?? { ...job, ...updated })
  }

  async downloadLog(jobId: string, userId: string) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== CASH_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }

    if (job.logFileId) {
      const file = await storedFileRepository.findById(job.logFileId)
      if (file) {
        const buffer = await localStorageProvider.getBuffer(file.storageKey)
        return {
          buffer,
          contentType: file.mimeType,
          filename: file.originalName || 'cash-entry-import-log.xlsx',
        }
      }
    }

    const rows = await importJobRepository.listAllRows(jobId)
    return buildCashCombinedImportLogFromRows(rows)
  }
}

export const cashEntryImportService = new CashEntryImportService()
