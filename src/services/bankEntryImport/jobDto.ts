import type { ImportJob, ImportJobStatus } from '@prisma/client'

type JobWithRelations = ImportJob & {
  file?: { id: string; originalName: string } | null
  bank?: { id: string; name: string } | null
  logFileId?: string | null
}

const TERMINAL: ImportJobStatus[] = ['completed', 'partial', 'failed', 'cancelled']

const MAPPING_PAUSE_STATUSES: ImportJobStatus[] = [
  'needs_bank_mapping',
  'needs_master_mapping',
  'needs_category_mapping',
]

export function mapImportJobDto(job: JobWithRelations) {
  const status = job.status
  const terminal = TERMINAL.includes(status)
  const errorReportAvailable =
    Boolean(job.logFileId) || job.failedCount > 0 || job.skippedCount > 0 || job.successCount > 0
  const mapping =
    job.mapping && typeof job.mapping === 'object'
      ? (job.mapping as Record<string, unknown>)
      : {}
  return {
    jobId: job.id,
    resource: job.resource,
    status,
    percent: job.percent,
    processedRows: job.processedRows,
    totalRows: job.totalRows,
    successCount: job.successCount,
    failedCount: job.failedCount,
    skippedCount: job.skippedCount,
    message: job.lastError ?? undefined,
    errorSummary: job.lastError ?? undefined,
    bankId: job.bankId,
    bankName: job.bank?.name,
    fileName: job.fileName,
    file: job.file
      ? { id: job.file.id, originalName: job.file.originalName }
      : { id: job.fileId, originalName: job.fileName },
    logFileId: job.logFileId ?? null,
    unresolvedBanks: (job as { unresolvedBanks?: unknown }).unresolvedBanks ?? [],
    unresolvedVendors: (mapping.unresolvedVendors as unknown[]) ?? [],
    unresolvedSecondarySites: (mapping.unresolvedSecondarySites as unknown[]) ?? [],
    unresolvedInvestors: (mapping.unresolvedInvestors as unknown[]) ?? [],
    unresolvedCategories: (mapping.unresolvedCategories as unknown[]) ?? [],
    unresolvedSubCategories: (mapping.unresolvedSubCategories as unknown[]) ?? [],
    startedAt: job.startedAt?.toISOString() ?? null,
    completedAt: job.completedAt?.toISOString() ?? null,
    createdAt: job.createdAt.toISOString(),
    canCancel: ['queued', 'processing', ...MAPPING_PAUSE_STATUSES].includes(status),
    canRetry: terminal && (job.failedCount > 0 || status === 'failed' || status === 'cancelled'),
    canResume: MAPPING_PAUSE_STATUSES.includes(status),
    needsBankMapping: status === 'needs_bank_mapping',
    needsVendorMapping: status === 'needs_master_mapping',
    needsCategoryMapping: status === 'needs_category_mapping',
    errorReportAvailable:
      (terminal || MAPPING_PAUSE_STATUSES.includes(status)) && errorReportAvailable,
  }
}
