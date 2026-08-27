import type { ImportJob, ImportJobStatus } from '@prisma/client'
import type { UnresolvedMastersBundle } from './types.js'
import { EMPTY_UNRESOLVED_MASTERS } from './types.js'

type JobWithRelations = ImportJob & {
  file?: { id: string; originalName: string } | null
  logFileId?: string | null
  unresolvedMasters?: unknown
}

const TERMINAL: ImportJobStatus[] = ['completed', 'partial', 'failed', 'cancelled']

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

export function mapCashImportJobDto(job: JobWithRelations) {
  const status = job.status
  const terminal = TERMINAL.includes(status)
  const unresolvedMasters = parseUnresolvedMasters(job.unresolvedMasters)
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
    unresolvedMasters,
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
