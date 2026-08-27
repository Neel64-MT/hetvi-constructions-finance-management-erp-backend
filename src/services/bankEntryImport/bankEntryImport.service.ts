import type { Request } from 'express'
import type { ImportJobStatus } from '@prisma/client'
import { logger } from '../../config/logger.js'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { importJobRepository } from '../../repositories/importJob.repository.js'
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
import { validateActiveBank } from '../finance/financeValidation.service.js'
import type {
  ListImportJobRowsQuery,
  ListImportJobsQuery,
  ResolveBanksBody,
  ResolveCategoriesBody,
  ResolveVendorsBody,
  RetryImportJobBody,
} from '../../validators/bankEntryImport.validator.js'
import { validateActiveVendor, parseVendorAliasMap } from '../billImport/agencyResolve.js'
import { upsertVendorAlias } from '../cashEntryImport/masterResolve.js'
import { upsertSecondarySiteAlias, validateActiveSecondarySite } from '../cashEntryImport/secondarySiteResolve.js'
import type { Prisma } from '@prisma/client'
import {
  BANK_ENTRY_IMPORT_MODULE,
  BANK_ENTRY_IMPORT_RESOURCE,
  DEFAULT_CASH_SKIP_KEYWORDS,
} from './types.js'
import { upsertBankTypeAlias } from './bankResolve.js'
import {
  normAlias,
  parseCategoryAliasMap,
  parseSubCategoryAliasMap,
  subCategoryAliasKey,
  validateActiveCategory,
  validateCategoryMappingPair,
} from './categoryResolve.js'
import { parseInvestorAliasMap, validateActiveInvestor } from './investorResolve.js'
import { mapImportJobDto } from './jobDto.js'
import { buildCombinedImportLogFromRows } from './report.js'
import {
  shouldUseFailedOnlyRetry,
  uniquePositiveInts,
  withRetryExcelRows,
  withoutRetryExcelRows,
} from '../common/import/retryFailedOnly.js'

export class BankEntryImportService {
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
      logger.warn({ err }, 'Bank entry import upload validation failed')
      await logCommonAudit(req, AuditAction.FILES_UPLOAD_FAILED, 'ImportJob', undefined, {
        resource: BANK_ENTRY_IMPORT_RESOURCE,
        reason: err instanceof Error ? err.message : 'upload_validation_failed',
      })
      throw err
    }

    const stored = await fileUploadService.upload(fileInput, req, BANK_ENTRY_IMPORT_MODULE)

    const job = await importJobRepository.create({
      resource: BANK_ENTRY_IMPORT_RESOURCE,
      status: 'queued',
      fileName: stored.originalName,
      file: { connect: { id: stored.id } },
      skipRules: {
        keywords: [...DEFAULT_CASH_SKIP_KEYWORDS],
        skipPaymentModeCash: true,
      },
      createdBy: req.user?.id ? { connect: { id: req.user.id } } : undefined,
    })

    getJobQueue().enqueue(JOB_TYPES.IMPORT_PROCESS, {
      jobId: job.id,
      resource: BANK_ENTRY_IMPORT_RESOURCE,
    })

    logger.info(
      { jobId: job.id, fileId: stored.id, fileName: stored.originalName },
      'Bank entry import upload accepted and queued',
    )

    await logCommonAudit(req, AuditAction.IMPORT_CREATE, 'ImportJob', job.id, {
      resource: BANK_ENTRY_IMPORT_RESOURCE,
      fileName: stored.originalName,
      status: 'queued',
    })
    await logActivity({
      req,
      category: 'user',
      action: 'import.bank_entries.upload',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: job.id,
      message: `Queued bank entry import ${stored.originalName}`,
    })

    const full = await importJobRepository.findById(job.id)
    return mapImportJobDto(full!)
  }

  async getJob(jobId: string, userId: string) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    return mapImportJobDto(job)
  }

  async listJobs(userId: string, query: ListImportJobsQuery) {
    const statuses = query.status as ImportJobStatus[] | undefined
    const skip = (query.page - 1) * query.limit
    const [rows, total] = await importJobRepository.listForUser(
      userId,
      skip,
      query.limit,
      BANK_ENTRY_IMPORT_RESOURCE,
      statuses,
    )
    return paginatedResult(
      rows.map((r) => mapImportJobDto(r)),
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

  async getUnresolvedBanks(jobId: string, userId: string) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    return {
      jobId,
      status: job.status,
      unresolvedBanks: (job.unresolvedBanks as unknown[]) ?? [],
    }
  }

  async resolveBanks(jobId: string, userId: string, body: ResolveBanksBody, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    if (job.status !== 'needs_bank_mapping') {
      throw new ConflictError('Job is not waiting for bank mapping', { status: job.status })
    }

    for (const m of body.mappings) {
      await validateActiveBank(m.bankId)
      await upsertBankTypeAlias(m.alias, m.bankId)
    }

    const unresolved = (job.unresolvedBanks as Array<{ alias: string }>) ?? []
    const mappedAliases = new Set(body.mappings.map((m) => m.alias.trim().toLowerCase()))
    const remaining = unresolved.filter(
      (u) => !mappedAliases.has(String(u.alias).trim().toLowerCase()),
    )

    await importJobRepository.update(jobId, {
      unresolvedBanks: remaining as object,
      lastError:
        remaining.length > 0
          ? `${remaining.length} Bank Type value(s) still need mapping`
          : null,
    })

    await logActivity({
      req,
      category: 'user',
      action: 'import.bank_entries.resolve_banks',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Resolved ${body.mappings.length} bank type alias(es)`,
    })

    return this.getUnresolvedBanks(jobId, userId)
  }

  async getUnresolvedVendors(jobId: string, userId: string) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    const mapping = (job.mapping ?? {}) as Record<string, unknown>
    const unresolvedVendors = (mapping.unresolvedVendors as unknown[]) ?? []
    const unresolvedSecondarySites = (mapping.unresolvedSecondarySites as unknown[]) ?? []
    const unresolvedInvestors = (mapping.unresolvedInvestors as unknown[]) ?? []
    return {
      jobId,
      status: job.status,
      unresolvedVendors,
      unresolvedSecondarySites,
      unresolvedInvestors,
    }
  }

  async resolveVendors(jobId: string, userId: string, body: ResolveVendorsBody, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    if (job.status !== 'needs_master_mapping') {
      throw new ConflictError('Job is not waiting for vendor mapping', { status: job.status })
    }

    for (const m of body.mappings ?? []) {
      await validateActiveVendor(m.vendorId)
      await upsertVendorAlias(m.alias, m.vendorId)
    }
    for (const m of body.secondarySiteMappings ?? []) {
      await validateActiveSecondarySite(m.secondarySiteId)
      await upsertSecondarySiteAlias(m.alias, m.secondarySiteId)
    }
    for (const m of body.investorMappings ?? []) {
      await validateActiveInvestor(m.investorId)
    }

    const mapping = (job.mapping ?? {}) as Record<string, unknown>
    const existing = parseVendorAliasMap(mapping)
    for (const m of body.mappings ?? []) {
      existing[m.alias.trim().toLowerCase()] = m.vendorId
    }
    const existingSecondary = (
      mapping.secondarySiteAliases && typeof mapping.secondarySiteAliases === 'object'
        ? { ...(mapping.secondarySiteAliases as Record<string, string>) }
        : {}
    )
    for (const m of body.secondarySiteMappings ?? []) {
      existingSecondary[m.alias.trim().toLowerCase()] = m.secondarySiteId
    }
    const existingInvestors = parseInvestorAliasMap(mapping)
    for (const m of body.investorMappings ?? []) {
      existingInvestors[m.alias.trim().toLowerCase()] = m.investorId
    }

    const unresolvedVendors = (mapping.unresolvedVendors as Array<{ alias: string }>) ?? []
    const mappedAliases = new Set((body.mappings ?? []).map((m) => m.alias.trim().toLowerCase()))
    const remainingVendors = unresolvedVendors.filter(
      (u) => !mappedAliases.has(String(u.alias).trim().toLowerCase()),
    )

    const unresolvedSecondary = (mapping.unresolvedSecondarySites as Array<{ alias: string }>) ?? []
    const mappedSites = new Set((body.secondarySiteMappings ?? []).map((m) => m.alias.trim().toLowerCase()))
    const remainingSecondary = unresolvedSecondary.filter(
      (u) => !mappedSites.has(String(u.alias).trim().toLowerCase()),
    )

    const unresolvedInvestors = (mapping.unresolvedInvestors as Array<{ alias: string }>) ?? []
    const mappedInvestors = new Set(
      (body.investorMappings ?? []).map((m) => m.alias.trim().toLowerCase()),
    )
    const remainingInvestors = unresolvedInvestors.filter(
      (u) => !mappedInvestors.has(String(u.alias).trim().toLowerCase()),
    )

    const remainingCount =
      remainingVendors.length + remainingSecondary.length + remainingInvestors.length
    await importJobRepository.update(jobId, {
      mapping: {
        ...mapping,
        vendorAliases: existing,
        secondarySiteAliases: existingSecondary,
        investorAliases: existingInvestors,
        unresolvedVendors: remainingVendors,
        unresolvedSecondarySites: remainingSecondary,
        unresolvedInvestors: remainingInvestors,
      } as unknown as Prisma.InputJsonValue,
      lastError: remainingCount > 0 ? `${remainingCount} value(s) still need mapping` : null,
    })

    await logActivity({
      req,
      category: 'user',
      action: 'import.bank_entries.resolve_vendors',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Resolved ${(body.mappings ?? []).length} party name(s), ${(body.secondarySiteMappings ?? []).length} secondary site(s), and ${(body.investorMappings ?? []).length} investor(s)`,
    })

    return this.getUnresolvedVendors(jobId, userId)
  }

  async getUnresolvedCategories(jobId: string, userId: string) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    const mapping = (job.mapping ?? {}) as Record<string, unknown>
    return {
      jobId,
      status: job.status,
      unresolvedCategories: (mapping.unresolvedCategories as unknown[]) ?? [],
      unresolvedSubCategories: (mapping.unresolvedSubCategories as unknown[]) ?? [],
    }
  }

  async resolveCategories(
    jobId: string,
    userId: string,
    body: ResolveCategoriesBody,
    req: Request,
  ) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    if (job.status !== 'needs_category_mapping') {
      throw new ConflictError('Job is not waiting for category mapping', { status: job.status })
    }

    const mapping = (job.mapping ?? {}) as Record<string, unknown>
    const existingCategoryAliases = parseCategoryAliasMap(mapping)
    const existingSubCategoryAliases = parseSubCategoryAliasMap(mapping)

    for (const m of body.categoryMappings ?? []) {
      await validateActiveCategory(m.categoryId)
      existingCategoryAliases[normAlias(m.alias)] = m.categoryId
    }

    for (const m of body.subCategoryMappings ?? []) {
      const particularKey = normAlias(m.particularAlias)
      const mappedCategoryId = existingCategoryAliases[particularKey] ?? m.categoryId
      if (mappedCategoryId !== m.categoryId) {
        throw new ValidationAppError('Sub category mapping category does not match Particular mapping', [
          {
            field: 'categoryId',
            message: `Particular "${m.particularAlias}" is mapped to a different category`,
          },
        ])
      }
      await validateCategoryMappingPair(m.categoryId, m.subCategoryId)
      existingSubCategoryAliases[subCategoryAliasKey(m.particularAlias, m.alias)] = {
        categoryId: m.categoryId,
        subCategoryId: m.subCategoryId,
      }
      if (!existingCategoryAliases[particularKey]) {
        existingCategoryAliases[particularKey] = m.categoryId
      }
    }

    const unresolvedCategories = (mapping.unresolvedCategories as Array<{ alias: string }>) ?? []
    const mappedCategoryKeys = new Set(
      (body.categoryMappings ?? []).map((m) => normAlias(m.alias)),
    )
    const remainingCategories = unresolvedCategories.filter(
      (u) => !mappedCategoryKeys.has(normAlias(String(u.alias))),
    )

    const unresolvedSubCategories =
      (mapping.unresolvedSubCategories as Array<{ particularAlias: string; alias: string }>) ?? []
    const mappedSubKeys = new Set(
      (body.subCategoryMappings ?? []).map((m) =>
        subCategoryAliasKey(m.particularAlias, m.alias),
      ),
    )
    const remainingSubCategories = unresolvedSubCategories.filter(
      (u) => !mappedSubKeys.has(subCategoryAliasKey(u.particularAlias, u.alias)),
    )

    const remainingCount = remainingCategories.length + remainingSubCategories.length
    await importJobRepository.update(jobId, {
      mapping: {
        ...mapping,
        categoryAliases: existingCategoryAliases,
        subCategoryAliases: existingSubCategoryAliases,
        unresolvedCategories: remainingCategories,
        unresolvedSubCategories: remainingSubCategories,
      } as unknown as Prisma.InputJsonValue,
      lastError:
        remainingCount > 0 ? `${remainingCount} category value(s) still need mapping` : null,
    })

    await logActivity({
      req,
      category: 'user',
      action: 'import.bank_entries.resolve_categories',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Resolved ${(body.categoryMappings ?? []).length} category value(s) and ${(body.subCategoryMappings ?? []).length} sub category value(s)`,
    })

    return this.getUnresolvedCategories(jobId, userId)
  }

  async resume(jobId: string, userId: string, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    if (
      job.status !== 'needs_bank_mapping' &&
      job.status !== 'needs_master_mapping' &&
      job.status !== 'needs_category_mapping'
    ) {
      throw new ConflictError('Job cannot be resumed in current status', { status: job.status })
    }

    if (job.status === 'needs_bank_mapping') {
      const remaining = (job.unresolvedBanks as unknown[]) ?? []
      if (remaining.length > 0) {
        throw new ValidationAppError('Unresolved Bank Type values remain', [
          { field: 'mappings', message: 'Map all Bank Type aliases before resume' },
        ])
      }
    }

    if (job.status === 'needs_master_mapping') {
      const mapping = (job.mapping ?? {}) as Record<string, unknown>
      const remainingVendors = (mapping.unresolvedVendors as unknown[]) ?? []
      const remainingSecondary = (mapping.unresolvedSecondarySites as unknown[]) ?? []
      const remainingInvestors = (mapping.unresolvedInvestors as unknown[]) ?? []
      if (
        remainingVendors.length > 0 ||
        remainingSecondary.length > 0 ||
        remainingInvestors.length > 0
      ) {
        throw new ValidationAppError('Unresolved Party Names, secondary sites, or investors remain', [
          {
            field: 'mappings',
            message: 'Map all Party Names, secondary sites, and investors before resume',
          },
        ])
      }
    }

    if (job.status === 'needs_category_mapping') {
      const mapping = (job.mapping ?? {}) as Record<string, unknown>
      const remainingCategories = (mapping.unresolvedCategories as unknown[]) ?? []
      const remainingSubCategories = (mapping.unresolvedSubCategories as unknown[]) ?? []
      if (remainingCategories.length > 0 || remainingSubCategories.length > 0) {
        throw new ValidationAppError('Unresolved Expense Category or Sub Category values remain', [
          {
            field: 'mappings',
            message: 'Map all Expense Category and Sub Category values before resume',
          },
        ])
      }
    }

    await importJobRepository.update(jobId, {
      status: 'queued',
      lastError: null,
      completedAt: null,
    })

    getJobQueue().enqueue(JOB_TYPES.IMPORT_PROCESS, {
      jobId,
      resource: BANK_ENTRY_IMPORT_RESOURCE,
      resume: true,
    })

    await logActivity({
      req,
      category: 'user',
      action: 'import.bank_entries.resume',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Resumed bank entry import ${jobId}`,
    })

    const full = await importJobRepository.findById(jobId)
    return mapImportJobDto(full!)
  }

  async cancel(jobId: string, userId: string, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    if (
      ![
        'queued',
        'processing',
        'needs_bank_mapping',
        'needs_master_mapping',
        'needs_category_mapping',
      ].includes(job.status)
    ) {
      throw new ConflictError('Import job cannot be cancelled in current status', {
        status: job.status,
      })
    }
    const updated = await importJobRepository.update(jobId, {
      status: 'cancelled',
      completedAt: new Date(),
      lastError: 'Cancelled by user',
    })
    logger.info({ jobId }, 'Bank entry import cancelled')
    await logActivity({
      req,
      category: 'user',
      action: 'import.bank_entries.cancel',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Cancelled bank entry import ${jobId}`,
    })
    return mapImportJobDto({ ...job, ...updated })
  }

  async retry(jobId: string, userId: string, body: RetryImportJobBody, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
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
      mapping: mapping as Prisma.InputJsonValue,
      lastError: null,
      completedAt: null,
      unresolvedBanks: [],
    })

    getJobQueue().enqueue(JOB_TYPES.IMPORT_PROCESS, {
      jobId,
      resource: BANK_ENTRY_IMPORT_RESOURCE,
      retry: true,
      mode: retryMode,
      ...(failedOnly ? { retryExcelRows: failedExcelRows } : {}),
    })

    logger.info({ jobId, mode: retryMode, retryExcelRows: failedExcelRows }, 'Bank entry import retry queued')
    await logActivity({
      req,
      category: 'user',
      action: 'import.bank_entries.retry',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Retry bank entry import ${jobId} (${retryMode})`,
    })

    const full = await importJobRepository.findById(jobId)
    return mapImportJobDto(full ?? { ...job, ...updated })
  }

  async downloadErrors(jobId: string, userId: string) {
    return this.downloadLog(jobId, userId)
  }

  async downloadLog(jobId: string, userId: string) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }

    // Always rebuild so opening-balance rows are omitted from the Failed sheet
    const rows = await importJobRepository.listAllRows(jobId)
    return buildCombinedImportLogFromRows(rows)
  }
}

export const bankEntryImportService = new BankEntryImportService()
