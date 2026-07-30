import type { ImportJobStatus, Prisma } from '@prisma/client'
import { createHash, randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'
import { logger } from '../../config/logger.js'
import { prisma } from '../../database/prisma.client.js'
import { importJobRepository } from '../../repositories/importJob.repository.js'
import { storedFileRepository } from '../../repositories/storedFile.repository.js'
import { round2, signedAmount } from '../../shared/finance/money.js'
import { bankEntryService } from '../bankEntry.service.js'
import {
  getCurrentBankBalance,
  lockBankRow,
  recalculateBankSnapshots,
} from '../finance/balance.service.js'
import { invalidateDashboardCache } from '../common/cache/index.js'
import { notificationService } from '../common/notification/notification.service.js'
import { getJobQueue } from '../common/queue/index.js'
import { JOB_TYPES, type QueueJob } from '../common/queue/jobQueue.js'
import { localStorageProvider } from '../common/storage/localStorageProvider.js'
import { loadBankResolutionMaps } from './bankResolve.js'
import { mapImportJobDto } from './jobDto.js'
import { readSheet1Workbook } from './reader.js'
import { buildCombinedImportLog, type LogFailRow, type LogSuccessRow } from './report.js'
import { mapRawToSheet1 } from './mapping.js'
import {
  checkSrNoDuplicates,
  classifySheet1Row,
  findDbDuplicate,
  type MasterLookupMaps,
} from './validate.js'
import {
  SHEET1_IGNORED_STORAGE_COLUMNS,
  SHEET1_MAPPING_WARNINGS,
  type UnresolvedBankAlias,
  type ValidatedImportRow,
} from './types.js'
import { processCashEntryImport } from '../cashEntryImport/worker.js'
import { processBillImport } from '../billImport/worker.js'

function buildJobMapping(headers: string[]) {
  return {
    headers,
    ignoredColumns: [...SHEET1_IGNORED_STORAGE_COLUMNS],
    warnings: [...SHEET1_MAPPING_WARNINGS],
  }
}

let workerRegistered = false

async function loadMasters(): Promise<MasterLookupMaps> {
  const [categories, subCategories, bankMaps] = await Promise.all([
    prisma.category.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
    }),
    prisma.subCategory.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, categoryId: true },
    }),
    loadBankResolutionMaps(),
  ])
  return {
    categoriesByName: new Map(categories.map((c) => [c.name.trim().toLowerCase(), c])),
    subCategoriesByKey: new Map(
      subCategories.map((s) => [`${s.categoryId}::${s.name.trim().toLowerCase()}`, s]),
    ),
    banksByName: bankMaps.banksByName,
    aliasesByName: bankMaps.aliasesByName,
  }
}

function computePercent(processed: number, total: number): number {
  if (total <= 0) return 100
  return Math.min(100, Math.round((processed / total) * 1000) / 10)
}

function finalStatus(success: number, failed: number, skipped: number): ImportJobStatus {
  if (failed === 0 && success + skipped > 0) return 'completed'
  if (success > 0 && failed > 0) return 'partial'
  if (success === 0 && failed > 0) return 'failed'
  if (success === 0 && failed === 0 && skipped > 0) return 'completed'
  return 'completed'
}

async function isCancelled(jobId: string): Promise<boolean> {
  const job = await importJobRepository.findByIdRaw(jobId)
  return job?.status === 'cancelled'
}

async function notifyComplete(jobId: string): Promise<void> {
  const job = await importJobRepository.findById(jobId)
  if (!job?.createdById) return
  // Mapping pause is shown in the import progress UI — skip in-app notification.
  if (job.status === 'needs_bank_mapping') return
  const dto = mapImportJobDto(job)
  try {
    await notificationService.enqueue({
      userId: job.createdById,
      channel: 'in_app',
      title: 'Bank import completed',
      body: `${dto.successCount} imported, ${dto.skippedCount} skipped, ${dto.failedCount} failed`,
      payload: {
        type: 'bank_entry_import',
        jobId: job.id,
        status: job.status,
        successCount: job.successCount,
        failedCount: job.failedCount,
        skippedCount: job.skippedCount,
      },
    })
  } catch (err) {
    logger.warn({ err, jobId }, 'Failed to enqueue import completion notification')
  }
}

async function persistLogFile(
  jobId: string,
  success: LogSuccessRow[],
  failed: LogFailRow[],
  uploadedById?: string | null,
): Promise<void> {
  const { buffer, filename } = await buildCombinedImportLog({ success, failed })
  const storedName = `${randomUUID()}.xlsx`
  const saved = await localStorageProvider.save(
    buffer,
    storedName,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  const checksum = createHash('sha256').update(buffer).digest('hex')
  const file = await storedFileRepository.create({
    originalName: filename,
    storedName: saved.storedName,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    sizeBytes: saved.sizeBytes,
    storageProvider: 'local',
    storageKey: saved.storageKey,
    checksum,
    uploadedById: uploadedById ?? undefined,
    module: 'bank-entry-import-log',
  })
  await importJobRepository.update(jobId, {
    logFile: { connect: { id: file.id } },
  })
}

async function rollbackJobEntries(jobId: string): Promise<void> {
  const successRows = await prisma.importJobRow.findMany({
    where: { jobId, status: 'success', createdEntryId: { not: null } },
    select: { createdEntryId: true },
  })
  const entryIds = successRows
    .map((r) => r.createdEntryId)
    .filter((id): id is string => Boolean(id))
  if (!entryIds.length) return

  const entries = await prisma.bankEntry.findMany({
    where: { id: { in: entryIds }, deletedAt: null },
    select: { id: true, bankId: true },
  })
  const bankIds = [...new Set(entries.map((e) => e.bankId))]

  await prisma.$transaction(async (tx) => {
    for (const bankId of bankIds) await lockBankRow(tx, bankId)
    await tx.bankEntry.updateMany({
      where: { id: { in: entryIds } },
      data: { deletedAt: new Date() },
    })
    for (const bankId of bankIds) await recalculateBankSnapshots(tx, bankId)
  })
  await prisma.importJobRow.deleteMany({ where: { jobId } })
}

export async function processBankEntryImport(job: QueueJob): Promise<void> {
  const jobId = String(job.payload.jobId ?? '')
  if (!jobId) {
    logger.warn({ payload: job.payload }, 'IMPORT_PROCESS missing jobId')
    return
  }

  logger.info({ jobId }, 'Bank entry import queue start')
  const existing = await importJobRepository.findById(jobId)
  if (!existing) return
  if (existing.status === 'cancelled') return
  if (['completed', 'partial', 'failed'].includes(existing.status)) return
  if (existing.status === 'needs_bank_mapping' && !job.payload.resume) {
    logger.info({ jobId }, 'Waiting for bank mapping — skip')
    return
  }

  await importJobRepository.update(jobId, {
    status: 'processing',
    startedAt: existing.startedAt ?? new Date(),
    lastError: null,
    successCount: 0,
    failedCount: 0,
    skippedCount: 0,
    processedRows: 0,
    percent: 0,
  })
  await prisma.importJobRow.deleteMany({ where: { jobId } })

  const logSuccess: LogSuccessRow[] = []
  const logFailed: LogFailRow[] = []

  try {
    const file = await storedFileRepository.findById(existing.fileId)
    if (!file) throw new Error('Stored import file not found')
    const buffer = await localStorageProvider.getBuffer(file.storageKey)
    const { headers, rows: rawRows } = await readSheet1Workbook(buffer)

    const mappedAll = rawRows.map(mapRawToSheet1)
    const srDup = checkSrNoDuplicates(mappedAll)
    if (srDup) {
      await importJobRepository.update(jobId, {
        status: 'failed',
        totalRows: rawRows.length,
        processedRows: 0,
        percent: 100,
        completedAt: new Date(),
        lastError: srDup,
        mapping: buildJobMapping(headers) as unknown as Prisma.InputJsonValue,
      })
      logFailed.push({ excelRow: 0, status: 'failed', reason: srDup })
      await persistLogFile(jobId, logSuccess, logFailed, existing.createdById)
      await notifyComplete(jobId)
      return
    }

    const masters = await loadMasters()
    const fileDupKeys = new Set<string>()
    const pendingOk: Array<Omit<ValidatedImportRow, 'bankId'> & { bankId?: string }> = []
    const unresolvedMap = new Map<string, UnresolvedBankAlias>()

    let successCount = 0
    let failedCount = 0
    let skippedCount = 0
    let processedRows = 0

    for (const raw of rawRows) {
      if (await isCancelled(jobId)) {
        await importJobRepository.update(jobId, {
          status: 'cancelled',
          completedAt: new Date(),
          lastError: 'Cancelled by user',
          processedRows,
          successCount,
          failedCount,
          skippedCount,
          percent: computePercent(processedRows, rawRows.length),
        })
        return
      }

      const outcome = classifySheet1Row(raw, masters, fileDupKeys)
      if (outcome.kind === 'skip') {
        skippedCount += 1
        processedRows += 1
        logFailed.push({
          excelRow: outcome.excelRow,
          srNo: outcome.mapped.srNo,
          status: 'skipped',
          reason: outcome.reason,
        })
        await importJobRepository.createRows([
          {
            jobId,
            excelRow: outcome.excelRow,
            status: 'skipped',
            reason: outcome.reason,
            raw: outcome.raw,
          },
        ])
        continue
      }
      if (outcome.kind === 'fail') {
        failedCount += 1
        processedRows += 1
        logFailed.push({
          excelRow: outcome.excelRow,
          srNo: outcome.mapped.srNo,
          status: 'failed',
          reason: outcome.reason,
        })
        await importJobRepository.createRows([
          {
            jobId,
            excelRow: outcome.excelRow,
            status: 'failed',
            reason: outcome.reason,
            field: outcome.field,
            raw: outcome.raw,
          },
        ])
        continue
      }

      if (!outcome.value.bankId) {
        const alias = outcome.value.bankType.trim()
        const key = alias.toLowerCase()
        const cur = unresolvedMap.get(key) ?? { alias, rowCount: 0, sampleRows: [] }
        cur.rowCount += 1
        if (cur.sampleRows.length < 5) cur.sampleRows.push(outcome.value.excelRow)
        unresolvedMap.set(key, cur)
      }
      pendingOk.push(outcome.value)
    }

    if (unresolvedMap.size > 0) {
      const unresolved = [...unresolvedMap.values()]
      await importJobRepository.update(jobId, {
        status: 'needs_bank_mapping',
        mapping: buildJobMapping(headers) as unknown as Prisma.InputJsonValue,
        unresolvedBanks: unresolved as unknown as Prisma.InputJsonValue,
        totalRows: rawRows.length,
        processedRows,
        successCount,
        failedCount,
        skippedCount,
        percent: computePercent(processedRows, rawRows.length),
        lastError: `${unresolved.length} Bank Type value(s) need mapping`,
        completedAt: null,
      })
      logger.info({ jobId, unresolved: unresolved.length }, 'Import paused for bank mapping')
      await notifyComplete(jobId)
      return
    }

    // All banks resolved — create entries
    const toCreate: ValidatedImportRow[] = []
    for (const item of pendingOk) {
      const bankId = item.bankId!
      const isDup = await findDbDuplicate(prisma, {
        date: item.date,
        title: item.title,
        amount: item.amount,
        bankId,
      })
      if (isDup) {
        skippedCount += 1
        processedRows += 1
        logFailed.push({
          excelRow: item.excelRow,
          srNo: item.srNo,
          status: 'skipped',
          reason: 'Duplicate already exists in database',
        })
        await importJobRepository.createRows([
          {
            jobId,
            excelRow: item.excelRow,
            status: 'skipped',
            reason: 'Duplicate already exists in database',
            raw: item.raw,
          },
        ])
        continue
      }
      toCreate.push({ ...item, bankId })
    }

    toCreate.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1
      return a.excelRow - b.excelRow
    })

    const byBank = new Map<string, ValidatedImportRow[]>()
    for (const row of toCreate) {
      const list = byBank.get(row.bankId) ?? []
      list.push(row)
      byBank.set(row.bankId, list)
    }

    const batchSize = env.IMPORT_BATCH_SIZE
    const createdEntryIds: string[] = []

    for (const [bankId, bankRows] of byBank) {
      let runningBalance = 0
      await prisma.$transaction(async (tx) => {
        await lockBankRow(tx, bankId)
        runningBalance = await getCurrentBankBalance(tx, bankId)
      })

      for (let i = 0; i < bankRows.length; i += batchSize) {
        if (await isCancelled(jobId)) {
          await rollbackJobEntries(jobId)
          await importJobRepository.update(jobId, {
            status: 'cancelled',
            completedAt: new Date(),
            lastError: 'Cancelled by user',
          })
          return
        }
        const chunk = bankRows.slice(i, i + batchSize)
        await prisma.$transaction(async (tx) => {
          await lockBankRow(tx, bankId)
          for (const item of chunk) {
            try {
              const entryType = item.operation === 'income' ? 'credit' : 'debit'
              if (entryType === 'debit') {
                const bank = await tx.bank.findFirst({
                  where: { id: bankId, deletedAt: null },
                })
                const ccLimit = bank?.ccLimit != null ? bank.ccLimit.toNumber() : 0
                if (item.amount > round2(runningBalance + ccLimit) + 0.0001) {
                  throw new Error(
                    `Insufficient bank balance (available ${round2(runningBalance + ccLimit)})`,
                  )
                }
              }
              const created = await bankEntryService.createImported(
                {
                  operation: item.operation,
                  date: item.date,
                  title: item.title,
                  amount: item.amount,
                  bankId,
                  categoryId: item.categoryId,
                  subCategoryId: item.subCategoryId,
                  reference: item.reference,
                  notes: item.notes,
                  capexOpex: item.capexOpex,
                },
                { tx, createdById: existing.createdById ?? undefined },
              )
              runningBalance = round2(runningBalance + signedAmount(entryType, item.amount))
              successCount += 1
              processedRows += 1
              createdEntryIds.push(created.id)
              logSuccess.push({
                excelRow: item.excelRow,
                srNo: item.srNo,
                date: item.date,
                party: item.title,
                amount: item.amount,
                operation: item.operation,
                bankType: item.bankType,
                bankId,
                entryId: created.id,
              })
              await importJobRepository.createRows(
                [
                  {
                    jobId,
                    excelRow: item.excelRow,
                    status: 'success',
                    raw: item.raw,
                    createdEntryId: created.id,
                  },
                ],
                tx,
              )
            } catch (err) {
              failedCount += 1
              processedRows += 1
              const message = err instanceof Error ? err.message : 'Row import failed'
              logFailed.push({
                excelRow: item.excelRow,
                srNo: item.srNo,
                status: 'failed',
                reason: message,
              })
              await importJobRepository.createRows(
                [
                  {
                    jobId,
                    excelRow: item.excelRow,
                    status: 'failed',
                    reason: message,
                    raw: item.raw,
                  },
                ],
                tx,
              )
            }
          }
        })
        await importJobRepository.update(jobId, {
          processedRows,
          successCount,
          failedCount,
          skippedCount,
          percent: computePercent(processedRows, rawRows.length),
        })
      }

      await prisma.$transaction(async (tx) => {
        await lockBankRow(tx, bankId)
        await recalculateBankSnapshots(tx, bankId)
      })
    }

    const status = finalStatus(successCount, failedCount, skippedCount)
    await importJobRepository.update(jobId, {
      status,
      mapping: buildJobMapping(headers) as unknown as Prisma.InputJsonValue,
      unresolvedBanks: [] as unknown as Prisma.InputJsonValue,
      totalRows: rawRows.length,
      processedRows: rawRows.length,
      successCount,
      failedCount,
      skippedCount,
      percent: 100,
      completedAt: new Date(),
      lastError:
        status === 'failed'
          ? 'All rows failed validation or import'
          : status === 'partial'
            ? 'Completed with some failed rows'
            : null,
    })

    await persistLogFile(jobId, logSuccess, logFailed, existing.createdById)
    void invalidateDashboardCache()
    logger.info(
      { jobId, status, successCount, failedCount, skippedCount },
      'Bank entry import queue finish',
    )
    await notifyComplete(jobId)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected import failure'
    logger.error({ err, jobId }, 'Bank entry import unexpected exception')
    await importJobRepository.update(jobId, {
      status: 'failed',
      percent: 100,
      completedAt: new Date(),
      lastError: message,
    })
    logFailed.push({ excelRow: 0, status: 'failed', reason: message })
    try {
      await persistLogFile(jobId, logSuccess, logFailed, existing.createdById)
    } catch {
      /* ignore */
    }
    await notifyComplete(jobId)
  }
}

export function ensureBankEntryImportWorker(): void {
  // Always (re)bind to the current queue instance — initJobQueue() may replace
  // the default in-process queue with Redis after modules have already loaded.
  getJobQueue().register(JOB_TYPES.IMPORT_PROCESS, async (job) => {
    const resource = String(job.payload.resource ?? 'bank-entries')
    if (resource === 'cash-entries') {
      await processCashEntryImport(job)
      return
    }
    if (resource === 'bills') {
      await processBillImport(job)
      return
    }
    if (resource !== 'bank-entries') return
    await processBankEntryImport(job)
  })
  if (!workerRegistered) {
    workerRegistered = true
    logger.info('Registered IMPORT_PROCESS worker for bank-entries, cash-entries, and bills')
  }
}
