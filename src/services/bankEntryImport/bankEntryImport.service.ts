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
import { validateActiveBank } from '../finance/financeValidation.service.js'
import { localStorageProvider } from '../common/storage/localStorageProvider.js'
import type {
  ListImportJobRowsQuery,
  ListImportJobsQuery,
  ResolveBanksBody,
  RetryImportJobBody,
} from '../../validators/bankEntryImport.validator.js'
import {
  BANK_ENTRY_IMPORT_MODULE,
  BANK_ENTRY_IMPORT_RESOURCE,
  DEFAULT_CASH_SKIP_KEYWORDS,
} from './types.js'
import { upsertBankTypeAlias } from './bankResolve.js'
import { mapImportJobDto } from './jobDto.js'
import { buildCombinedImportLogFromRows } from './report.js'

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

  async resume(jobId: string, userId: string, req: Request) {
    const job = await importJobRepository.findById(jobId)
    if (!job || job.resource !== BANK_ENTRY_IMPORT_RESOURCE) {
      throw new NotFoundError('Import job not found')
    }
    if (job.createdById && job.createdById !== userId) {
      throw new NotFoundError('Import job not found')
    }
    if (job.status !== 'needs_bank_mapping') {
      throw new ConflictError('Job cannot be resumed in current status', { status: job.status })
    }

    const remaining = (job.unresolvedBanks as unknown[]) ?? []
    if (remaining.length > 0) {
      throw new ValidationAppError('Unresolved Bank Type values remain', [
        { field: 'mappings', message: 'Map all Bank Type aliases before resume' },
      ])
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
    if (!['queued', 'processing', 'needs_bank_mapping'].includes(job.status)) {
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

    await prisma.importJobRow.deleteMany({ where: { jobId } })

    const updated = await importJobRepository.update(jobId, {
      status: 'queued',
      processedRows: 0,
      successCount: 0,
      failedCount: 0,
      skippedCount: 0,
      percent: 0,
      lastError: null,
      completedAt: null,
      startedAt: null,
      unresolvedBanks: [],
    })

    getJobQueue().enqueue(JOB_TYPES.IMPORT_PROCESS, {
      jobId,
      resource: BANK_ENTRY_IMPORT_RESOURCE,
      retry: true,
      mode: body.mode,
    })

    logger.info({ jobId, mode: body.mode }, 'Bank entry import retry queued')
    await logActivity({
      req,
      category: 'user',
      action: 'import.bank_entries.retry',
      module: 'import',
      resourceType: 'ImportJob',
      resourceId: jobId,
      message: `Retry bank entry import ${jobId} (${body.mode})`,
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

    if (job.logFileId) {
      const file = await storedFileRepository.findById(job.logFileId)
      if (file) {
        const buffer = await localStorageProvider.getBuffer(file.storageKey)
        return {
          buffer,
          contentType: file.mimeType,
          filename: file.originalName || 'bank-entry-import-log.xlsx',
        }
      }
    }

    const rows = await importJobRepository.listAllRows(jobId)
    return buildCombinedImportLogFromRows(rows)
  }
}

export const bankEntryImportService = new BankEntryImportService()
