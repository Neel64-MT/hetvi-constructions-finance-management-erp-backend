import type { Request } from 'express'
import type { ImportJobStatus, Prisma } from '@prisma/client'
import { logger } from '../../config/logger.js'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { prisma } from '../../database/prisma.client.js'
import { importJobRepository } from '../../repositories/importJob.repository.js'
import { storedFileRepository } from '../../repositories/storedFile.repository.js'
import {
  ConflictError,
  NotFoundError,
  ValidationAppError,
} from '../../shared/exceptions/AppError.js'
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
  CreateBillImportAgencyBody,
  ListImportJobRowsQuery,
  ListImportJobsQuery,
  ResolveBillAgenciesBody,
  RetryImportJobBody,
} from '../../validators/billImport.validator.js'
import {
  BILL_IMPORT_MODULE,
  BILL_IMPORT_RESOURCE,
  EMPTY_UNRESOLVED_AGENCIES,
  type UnresolvedAgenciesBundle,
} from './types.js'
import { validateActiveVendor } from './agencyResolve.js'
import { validateActiveSite } from './siteResolve.js'
import { createSite, createVendor } from '../cashEntryImport/masterResolve.js'
import { invalidateLookupsCache } from '../common/cache/index.js'
import { mapBillImportJobDto } from './jobDto.js'
import { buildBillCombinedImportLogFromRows } from './reportFromRows.js'
import {
  shouldUseFailedOnlyRetry,
  uniquePositiveInts,
  withRetryExcelRows,
  withoutRetryExcelRows,
} from '../common/import/retryFailedOnly.js'

function parseUnresolved(raw: unknown): UnresolvedAgenciesBundle {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_UNRESOLVED_AGENCIES }
  const o = raw as Partial<UnresolvedAgenciesBundle>
  return {
    agencies: Array.isArray(o.agencies) ? o.agencies : [],
    sites: Array.isArray(o.sites) ? o.sites : [],
  }
}

function parseMapping(raw: unknown): {
  vendorAliases: Record<string, string>
  siteAliases: Record<string, string>
} {
  if (!raw || typeof raw !== 'object') return { vendorAliases: {}, siteAliases: {} }
  const o = raw as {
    vendorAliases?: Record<string, string>
    agencyAliases?: Record<string, string>
    siteAliases?: Record<string, string>
  }
  return {
    vendorAliases: o.vendorAliases ?? o.agencyAliases ?? {},
    siteAliases: o.siteAliases ?? {},
  }
}

function norm(s: string): string {
  return s.trim().toLowerCase()
}

export class BillImportService {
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

    fileUploadService.validateFile(fileInput, IMPORT_MIME_TYPES)
    await scanUploadedBuffer(req.file.buffer, {
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
    })

    const stored = await fileUploadService.upload(fileInput, req, BILL_IMPORT_MODULE)

    const job = await importJobRepository.create({
      resource: BILL_IMPORT_RESOURCE,
      status: 'queued',
      fileName: stored.originalName,
      file: { connect: { id: stored.id } },
      createdBy: req.user?.id ? { connect: { id: req.user.id } } : undefined,
    })

    getJobQueue().enqueue(JOB_TYPES.IMPORT_PROCESS, {
      jobId: job.id,
      resource: BILL_IMPORT_RESOURCE,
    })

    logger.info({ jobId: job.id, fileName: stored.originalName }, 'Bill import queued')

    await logCommonAudit(req, AuditAction.IMPORT_CREATE, 'ImportJob', job.id, {
      resource: BILL_IMPORT_RESOURCE,
      fileName: stored.originalName,
    })

    const full = await importJobRepository.findById(job.id)
    return mapBillImportJobDto(full!)
  }

  async getJob(jobId: string, userId: string) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BILL_IMPORT_RESOURCE) throw new NotFoundError('Import job not found')
    if (job.createdById && job.createdById !== userId) throw new NotFoundError('Import job not found')
    return mapBillImportJobDto(job)
  }

  async listJobs(userId: string, query: ListImportJobsQuery) {
    const statuses = query.status as ImportJobStatus[] | undefined
    const skip = (query.page - 1) * query.limit
    const [rows, total] = await importJobRepository.listForUser(
      userId,
      skip,
      query.limit,
      BILL_IMPORT_RESOURCE,
      statuses,
    )
    return paginatedResult(rows.map((r) => mapBillImportJobDto(r)), query.page, query.limit, total)
  }

  async listRows(jobId: string, userId: string, query: ListImportJobRowsQuery) {
    await this.getJob(jobId, userId)
    const skip = (query.page - 1) * query.limit
    const statusFilter = query.status ? ([query.status] as Array<'success' | 'skipped' | 'failed'>) : undefined
    const [rows, total] = await importJobRepository.listRows(jobId, skip, query.limit, statusFilter)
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
    const job = await this.getJob(jobId, userId)
    return {
      jobId,
      status: job.status,
      unresolvedMasters: parseUnresolved(
        (await importJobRepository.findByIdRaw(jobId))?.unresolvedMasters,
      ),
    }
  }

  async resolveMasters(jobId: string, userId: string, body: ResolveBillAgenciesBody, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BILL_IMPORT_RESOURCE) throw new NotFoundError('Import job not found')
    if (job.createdById && job.createdById !== userId) throw new NotFoundError('Import job not found')
    if (job.status !== 'needs_master_mapping') {
      throw new ConflictError('Job is not waiting for master mapping', { status: job.status })
    }

    const mapping = parseMapping(job.mapping)
    const vendorAliases = { ...mapping.vendorAliases }
    const siteAliases = { ...mapping.siteAliases }
    const mappedVendors = new Set<string>()
    const mappedSites = new Set<string>()

    const vendorMappings =
      body.vendorMappings ??
      (body.agencyMappings ?? []).map((m) => ({ alias: m.alias, vendorId: m.agencyId }))

    for (const m of vendorMappings) {
      await validateActiveVendor(m.vendorId)
      vendorAliases[norm(m.alias)] = m.vendorId
      mappedVendors.add(norm(m.alias))
    }

    for (const m of body.siteMappings ?? []) {
      await validateActiveSite(m.siteId)
      siteAliases[norm(m.alias)] = m.siteId
      mappedSites.add(norm(m.alias))
    }

    const current = parseUnresolved(job.unresolvedMasters)
    const remaining: UnresolvedAgenciesBundle = {
      agencies: current.agencies.filter((a) => !mappedVendors.has(norm(a.alias))),
      sites: current.sites.filter((s) => !mappedSites.has(norm(s.alias))),
    }

    const parts: string[] = []
    if (remaining.agencies.length) parts.push(`${remaining.agencies.length} party name(s)`)
    if (remaining.sites.length) parts.push(`${remaining.sites.length} site name(s)`)

    await importJobRepository.update(jobId, {
      unresolvedMasters: remaining as unknown as Prisma.InputJsonValue,
      mapping: { ...mapping, vendorAliases, siteAliases } as unknown as Prisma.InputJsonValue,
      lastError: parts.length ? `${parts.join(' and ')} still need mapping` : null,
    })

    await logActivity({
      req,
      category: 'user',
      action: 'import.bills.resolve_masters',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Resolved bill import party/site mappings for job ${jobId}`,
    })

    return this.getUnresolvedMasters(jobId, userId)
  }

  async createAgencyMaster(body: CreateBillImportAgencyBody) {
    const vendor = await createVendor(body.name)
    return {
      id: vendor.id,
      name: vendor.name,
      status: String((vendor as { status?: string }).status ?? 'active'),
    }
  }

  async createSiteMaster(body: CreateBillImportAgencyBody) {
    const site = await createSite(body.name)
    await invalidateLookupsCache()
    return {
      id: site.id,
      name: site.name,
      status: String((site as { status?: string }).status ?? 'active'),
    }
  }

  /** Fresh vendor list for party mapping dropdown (bypasses lookups cache). */
  async listVendorsForMapping() {
    return prisma.vendor.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true, status: true },
      orderBy: { name: 'asc' },
    })
  }

  /** Fresh site list for site mapping dropdown. */
  async listSitesForMapping() {
    return prisma.site.findMany({
      where: { deletedAt: null, status: 'active', parentSiteId: null },
      select: { id: true, name: true, status: true },
      orderBy: { name: 'asc' },
    })
  }

  async resume(jobId: string, userId: string, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BILL_IMPORT_RESOURCE) throw new NotFoundError('Import job not found')
    if (job.createdById && job.createdById !== userId) throw new NotFoundError('Import job not found')
    if (job.status !== 'needs_master_mapping') {
      throw new ConflictError('Job cannot be resumed in current status', { status: job.status })
    }

    const remaining = parseUnresolved(job.unresolvedMasters)
    if (remaining.agencies.length > 0) {
      throw new ValidationAppError('Unresolved party names remain', [
        { field: 'mappings', message: 'Map all Party aliases before resume' },
      ])
    }

    await importJobRepository.update(jobId, {
      status: 'queued',
      lastError: null,
      completedAt: null,
    })

    getJobQueue().enqueue(JOB_TYPES.IMPORT_PROCESS, {
      jobId,
      resource: BILL_IMPORT_RESOURCE,
      resume: true,
    })

    await logActivity({
      req,
      category: 'user',
      action: 'import.bills.resume',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Resumed bill import ${jobId}`,
    })

    const full = await importJobRepository.findById(jobId)
    return mapBillImportJobDto(full!)
  }

  async cancel(jobId: string, userId: string, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BILL_IMPORT_RESOURCE) throw new NotFoundError('Import job not found')
    if (job.createdById && job.createdById !== userId) throw new NotFoundError('Import job not found')
    if (!['queued', 'processing', 'needs_master_mapping'].includes(job.status)) {
      throw new ConflictError('Import job cannot be cancelled in current status', { status: job.status })
    }
    const updated = await importJobRepository.update(jobId, {
      status: 'cancelled',
      completedAt: new Date(),
      lastError: 'Cancelled by user',
    })
    await logActivity({
      req,
      category: 'user',
      action: 'import.bills.cancel',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Cancelled bill import ${jobId}`,
    })
    return mapBillImportJobDto({ ...job, ...updated })
  }

  async retry(jobId: string, userId: string, body: RetryImportJobBody, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BILL_IMPORT_RESOURCE) throw new NotFoundError('Import job not found')
    if (job.createdById && job.createdById !== userId) throw new NotFoundError('Import job not found')
    if (!['failed', 'partial', 'cancelled'].includes(job.status)) {
      throw new ConflictError('Import job cannot be retried in current status', { status: job.status })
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

    await importJobRepository.update(jobId, {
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
      mapping: mapping as Prisma.InputJsonValue,
      completedAt: null,
      lastError: null,
      unresolvedMasters: EMPTY_UNRESOLVED_AGENCIES as unknown as Prisma.InputJsonValue,
    })

    getJobQueue().enqueue(JOB_TYPES.IMPORT_PROCESS, {
      jobId,
      resource: BILL_IMPORT_RESOURCE,
      retry: true,
      mode: retryMode,
      ...(failedOnly ? { retryExcelRows: failedExcelRows } : {}),
    })

    await logActivity({
      req,
      category: 'user',
      action: 'import.bills.retry',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Retried bill import ${jobId} (${retryMode})`,
    })

    const full = await importJobRepository.findById(jobId)
    return mapBillImportJobDto(full!)
  }

  async downloadLog(jobId: string, userId: string) {
    const job = await this.getJob(jobId, userId)
    // Prefer rebuilding from persisted rows so Failed sheet includes Party / Bill No / Site / Reason.
    const rows = await importJobRepository.listAllRows(jobId)
    if (rows.length > 0) {
      return buildBillCombinedImportLogFromRows(rows)
    }
    if (job.logFileId) {
      const file = await storedFileRepository.findById(job.logFileId)
      if (file) {
        const buffer = await localStorageProvider.getBuffer(file.storageKey)
        return { buffer, filename: file.originalName, contentType: file.mimeType }
      }
    }
    return buildBillCombinedImportLogFromRows([])
  }
}

export const billImportService = new BillImportService()
