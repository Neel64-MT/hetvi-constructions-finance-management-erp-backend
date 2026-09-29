import type { ImportJob, ImportJobStatus } from '@prisma/client'
import type { UnresolvedAgenciesBundle } from './types.js'
import { EMPTY_UNRESOLVED_AGENCIES } from './types.js'

type JobWithRelations = ImportJob & {
  file?: { id: string; originalName: string } | null
  logFileId?: string | null
  unresolvedMasters?: unknown
}

const TERMINAL: ImportJobStatus[] = ['completed', 'partial', 'failed', 'cancelled']

function parseUnresolvedAgencies(raw: unknown): UnresolvedAgenciesBundle {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_UNRESOLVED_AGENCIES }
  const o = raw as Partial<UnresolvedAgenciesBundle>
  return {
    agencies: Array.isArray(o.agencies) ? o.agencies : [],
    sites: Array.isArray(o.sites) ? o.sites : [],
  }
}

export function mapBillImportJobDto(job: JobWithRelations) {
  const status = job.status
  const terminal = TERMINAL.includes(status)
  const unresolved = parseUnresolvedAgencies(job.unresolvedMasters)
  const errorReportAvailable =
    Boolean(job.logFileId) || job.failedCount > 0 || job.skippedCount > 0 || job.successCount > 0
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
    fileName: job.fileName,
    file: job.file
      ? { id: job.file.id, originalName: job.file.originalName }
      : { id: job.fileId, originalName: job.fileName },
    logFileId: job.logFileId ?? null,
    unresolvedMasters: unresolved,
    unresolvedAgencies: unresolved.agencies,
    startedAt: job.startedAt?.toISOString() ?? null,
    completedAt: job.completedAt?.toISOString() ?? null,
    createdAt: job.createdAt.toISOString(),
    canCancel: status === 'queued' || status === 'processing' || status === 'needs_master_mapping',
    canRetry: terminal && (job.failedCount > 0 || status === 'failed' || status === 'cancelled'),
    canResume: status === 'needs_master_mapping',
    needsMasterMapping: status === 'needs_master_mapping',
    needsBankMapping: false,
    errorReportAvailable: (terminal || status === 'needs_master_mapping') && errorReportAvailable,
  }
}
