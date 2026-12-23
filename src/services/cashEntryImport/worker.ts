import type { ImportJobStatus, Prisma } from '@prisma/client'
import { createHash, randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'
import { logger } from '../../config/logger.js'
import { prisma } from '../../database/prisma.client.js'
import { importJobRepository } from '../../repositories/importJob.repository.js'
import { storedFileRepository } from '../../repositories/storedFile.repository.js'
import { round2, signedAmount } from '../../shared/finance/money.js'
import { cashEntryService } from '../cashEntry.service.js'
import {
  getCurrentCashBalance,
  lockCashSettings,
  recalculateCashSnapshots,
} from '../finance/balance.service.js'
import { invalidateDashboardCache } from '../common/cache/index.js'
import { notificationService } from '../common/notification/notification.service.js'
import { type QueueJob } from '../common/queue/jobQueue.js'
import { localStorageProvider } from '../common/storage/localStorageProvider.js'
import { isNonSitePlaceholderName } from '../common/import/excelCells.js'
import { parseInvestorAliasMap } from '../bankEntryImport/investorResolve.js'
import { processInvestmentImportRow } from '../bankEntryImport/investmentImport.js'
import { processLoanImportRow } from '../bankEntryImport/loanImport.js'
import type {
  ValidatedInvestmentImportRow,
  ValidatedLoanRow,
} from '../bankEntryImport/types.js'
import { mapCashImportJobDto } from './jobDto.js'
import { loadCashMasterMaps } from './masterResolve.js'
import { readCashSheet1Workbook } from './reader.js'
import {
  buildCashCombinedImportLog,
  persistedRowsToCashLogs,
  type CashLogFailRow,
  type CashLogSuccessRow,
} from './report.js'
import { mapRawToCashSheet1 } from './mapping.js'
import {
  checkSrNoDuplicates,
  classifyCashSheet1Row,
  findCashDbDuplicate,
} from './validate.js'
import {
  CASH_ENTRY_IMPORT_LOG_MODULE,
  CASH_SHEET1_IGNORED_STORAGE_COLUMNS,
  CASH_SHEET1_MAPPING_WARNINGS,
  EMPTY_UNRESOLVED_MASTERS,
  type UnresolvedMasterAlias,
  type UnresolvedMastersBundle,
  type ValidatedCashImportItem,
  type ValidatedCashImportRow,
} from './types.js'
import { userFacingErrorMessage } from '../../shared/errors/userFacingMessage.js'
import {
  filterRowsByExcelRow,
  keptProgressForFailedOnlyRetry,
  mergeRetryFields,
  resolveFailedOnlyRetry,
  withoutRetryExcelRows,
} from '../common/import/retryFailedOnly.js'

function buildJobMapping(headers: string[]) {
  return {
    headers,
    ignoredColumns: [...CASH_SHEET1_IGNORED_STORAGE_COLUMNS],
    warnings: [...CASH_SHEET1_MAPPING_WARNINGS],
  }
}

function mappingForPause(
  headers: string[],
  extra: Record<string, unknown>,
  existingMapping: unknown,
) {
  return mergeRetryFields({ ...buildJobMapping(headers), ...extra }, existingMapping)
}

function bumpUnresolved(
  map: Map<string, UnresolvedMasterAlias>,
  alias: string,
  excelRow: number,
): void {
  const key = alias.trim().toLowerCase()
  if (!key) return
  const cur = map.get(key) ?? { alias: alias.trim(), rowCount: 0, sampleRows: [] }
  cur.rowCount += 1
  if (cur.sampleRows.length < 5) cur.sampleRows.push(excelRow)
  map.set(key, cur)
}

function collectUnresolvedMasters(
  item: ValidatedCashImportRow,
  mapped: ReturnType<typeof mapRawToCashSheet1>,
  sites: Map<string, UnresolvedMasterAlias>,
  _secondarySites: Map<string, UnresolvedMasterAlias>,
  vendors: Map<string, UnresolvedMasterAlias>,
  employees: Map<string, UnresolvedMasterAlias>,
): void {
  const siteName = mapped.siteName.trim()
  // Skip blank/dash and Type-like placeholders (Investment, Loan, …) — not real sites.
  if (siteName && !isNonSitePlaceholderName(siteName) && !item.siteId && !item.refSiteId) {
    bumpUnresolved(sites, siteName, item.excelRow)
  }
  if (mapped.contractor.trim() && !item.vendorId) {
    bumpUnresolved(vendors, mapped.contractor, item.excelRow)
  }
  // Ref and Paymentor are both Employee masters.
  if (!item.paymentByEmployeeId) {
    if (mapped.paymentor.trim()) {
      bumpUnresolved(employees, mapped.paymentor.trim(), item.excelRow)
    }
    if (mapped.ref.trim()) {
      bumpUnresolved(employees, mapped.ref.trim(), item.excelRow)
    }
  }
}

function bundleFromMaps(
  sites: Map<string, UnresolvedMasterAlias>,
  secondarySites: Map<string, UnresolvedMasterAlias>,
  vendors: Map<string, UnresolvedMasterAlias>,
  employees: Map<string, UnresolvedMasterAlias>,
  investors: Map<string, UnresolvedMasterAlias> = new Map(),
): UnresolvedMastersBundle {
  return {
    sites: [...sites.values()],
    secondarySites: [...secondarySites.values()],
    vendors: [...vendors.values()],
    employees: [...employees.values()],
    investors: [...investors.values()],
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

let workerRegistered = false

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
  const dto = mapCashImportJobDto(job)
  try {
    await notificationService.enqueue({
      userId: job.createdById,
      channel: 'in_app',
      title:
        job.status === 'needs_master_mapping'
          ? 'Cash import needs master mapping'
          : 'Cash import completed',
      body:
        job.status === 'needs_master_mapping'
          ? 'Resolve unknown Site, Vendor, Employee, or Investor values to continue'
          : `${dto.successCount} imported, ${dto.skippedCount} skipped, ${dto.failedCount} failed`,
      payload: {
        type: 'cash_entry_import',
        jobId: job.id,
        status: job.status,
        successCount: job.successCount,
        failedCount: job.failedCount,
        skippedCount: job.skippedCount,
      },
    })
  } catch (err) {
    logger.warn({ err, jobId }, 'Failed to enqueue cash import completion notification')
  }
}

async function persistLogFile(
  jobId: string,
  success: CashLogSuccessRow[],
  failed: CashLogFailRow[],
  uploadedById?: string | null,
): Promise<void> {
  const { buffer, filename } = await buildCashCombinedImportLog({ success, failed })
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
    module: CASH_ENTRY_IMPORT_LOG_MODULE,
  })
  await importJobRepository.update(jobId, {
    logFile: { connect: { id: file.id } },
  })
}

async function rollbackJobEntries(jobId: string, excelRows?: number[] | null): Promise<void> {
  const successRows = await prisma.importJobRow.findMany({
    where: {
      jobId,
      status: 'success',
      createdEntryId: { not: null },
      ...(excelRows?.length ? { excelRow: { in: excelRows } } : {}),
    },
    select: { createdEntryId: true },
  })
  const entryIds = successRows
    .map((r) => r.createdEntryId)
    .filter((id): id is string => Boolean(id))
  if (!entryIds.length) return

  await prisma.$transaction(async (tx) => {
    await lockCashSettings(tx)
    await tx.cashEntry.updateMany({
      where: { id: { in: entryIds } },
      data: { deletedAt: new Date() },
    })
    await recalculateCashSnapshots(tx)
  })
  await prisma.importJobRow.deleteMany({
    where: excelRows?.length ? { jobId, excelRow: { in: excelRows } } : { jobId },
  })
}

export async function processCashEntryImport(job: QueueJob): Promise<void> {
  const jobId = String(job.payload.jobId ?? '')
  if (!jobId) {
    logger.warn({ payload: job.payload }, 'IMPORT_PROCESS cash missing jobId')
    return
  }

  logger.info({ jobId }, 'Cash entry import queue start')
  const existing = await importJobRepository.findById(jobId)
  if (!existing) return
  if (existing.status === 'cancelled') return
  if (['completed', 'partial', 'failed'].includes(existing.status)) return
  if (existing.status === 'needs_master_mapping' && !job.payload.resume) {
    logger.info({ jobId }, 'Waiting for master mapping — skip')
    return
  }

  const { failedOnly, retryExcelRows } = resolveFailedOnlyRetry(
    existing.mapping,
    job.payload as Record<string, unknown>,
  )
  const rollbackExcelRows = failedOnly ? retryExcelRows : null

  const logSuccess: CashLogSuccessRow[] = []
  const logFailed: CashLogFailRow[] = []

  if (failedOnly && retryExcelRows?.length) {
    await importJobRepository.deleteRowsForExcelRows(jobId, retryExcelRows)
    const kept = await importJobRepository.listAllRows(jobId)
    const seeded = persistedRowsToCashLogs(kept)
    logSuccess.push(...seeded.success)
    logFailed.push(...seeded.failed)
    await importJobRepository.update(jobId, {
      status: 'processing',
      startedAt: existing.startedAt ?? new Date(),
      lastError: null,
      failedCount: 0,
      successCount: kept.filter((r) => r.status === 'success').length,
      skippedCount: kept.filter((r) => r.status === 'skipped').length,
    })
  } else {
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
  }

  try {
    const file = await storedFileRepository.findById(existing.fileId)
    if (!file) throw new Error('Stored import file not found')
    const buffer = await localStorageProvider.getBuffer(file.storageKey)
    const { headers, rows: rawRows } = await readCashSheet1Workbook(buffer)
    const rowsToProcess = filterRowsByExcelRow(rawRows, failedOnly ? retryExcelRows : null)

    const mappedAll = rawRows.map(mapRawToCashSheet1)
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

    const masters = await loadCashMasterMaps()
    const storedMapping =
      existing.mapping && typeof existing.mapping === 'object'
        ? (existing.mapping as Record<string, unknown>)
        : {}
    const storedInvestorAliases = parseInvestorAliasMap(storedMapping)
    const fileDupKeys = new Set<string>()
    const pendingOk: Array<{
      value: ValidatedCashImportItem
      mapped: ReturnType<typeof mapRawToCashSheet1>
    }> = []
    const unresolvedSites = new Map<string, UnresolvedMasterAlias>()
    const unresolvedSecondarySites = new Map<string, UnresolvedMasterAlias>()
    const unresolvedVendors = new Map<string, UnresolvedMasterAlias>()
    const unresolvedEmployees = new Map<string, UnresolvedMasterAlias>()
    const unresolvedInvestors = new Map<string, UnresolvedMasterAlias>()

    let successCount = failedOnly ? logSuccess.length : 0
    let failedCount = 0
    let skippedCount = failedOnly ? logFailed.filter((r) => r.status === 'skipped').length : 0
    let processedRows = failedOnly
      ? keptProgressForFailedOnlyRetry({
          totalRows: existing.totalRows > 0 ? existing.totalRows : rawRows.length,
          retryCount: rowsToProcess.length,
          successCount,
          skippedCount,
        }).processedRows
      : 0

    for (const raw of rowsToProcess) {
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

      const outcome = classifyCashSheet1Row(
        raw,
        masters,
        fileDupKeys,
        unresolvedInvestors,
        storedInvestorAliases,
        unresolvedVendors,
      )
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
      pendingOk.push({ value: outcome.value, mapped: outcome.mapped })
    }

    for (const item of pendingOk) {
      if (item.value.kind === 'cash') {
        collectUnresolvedMasters(
          item.value,
          item.mapped,
          unresolvedSites,
          unresolvedSecondarySites,
          unresolvedVendors,
          unresolvedEmployees,
        )
      }
    }

    const unresolvedBundle = bundleFromMaps(
      unresolvedSites,
      unresolvedSecondarySites,
      unresolvedVendors,
      unresolvedEmployees,
      unresolvedInvestors,
    )
    if (hasUnresolved(unresolvedBundle)) {
      const totalUnresolved =
        unresolvedBundle.sites.length +
        unresolvedBundle.secondarySites.length +
        unresolvedBundle.vendors.length +
        unresolvedBundle.employees.length +
        unresolvedBundle.investors.length
      await importJobRepository.update(jobId, {
        status: 'needs_master_mapping',
        mapping: mappingForPause(
          headers,
          { investorAliases: storedInvestorAliases },
          existing.mapping,
        ) as unknown as Prisma.InputJsonValue,
        unresolvedMasters: unresolvedBundle as unknown as Prisma.InputJsonValue,
        totalRows: rawRows.length,
        processedRows,
        successCount,
        failedCount,
        skippedCount,
        percent: computePercent(processedRows, rawRows.length),
        lastError: `${totalUnresolved} master value(s) need mapping`,
        completedAt: null,
      })
      logger.info({ jobId, unresolved: totalUnresolved }, 'Cash import paused for master mapping')
      await notifyComplete(jobId)
      return
    }

    const cashRows: ValidatedCashImportRow[] = []
    const loanRows: ValidatedLoanRow[] = []
    const investmentRows: ValidatedInvestmentImportRow[] = []
    for (const item of pendingOk) {
      if (item.value.kind === 'cash') cashRows.push(item.value)
      else if (item.value.kind === 'loan') loanRows.push(item.value)
      else if (item.value.kind === 'investment') investmentRows.push(item.value)
    }

    // --- Investment / UPAD ---
    investmentRows.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1
      return a.excelRow - b.excelRow
    })
    for (const item of investmentRows) {
      if (await isCancelled(jobId)) {
        await rollbackJobEntries(jobId, rollbackExcelRows)
        await importJobRepository.update(jobId, {
          status: 'cancelled',
          completedAt: new Date(),
          lastError: 'Cancelled by user',
        })
        return
      }
      try {
        const result = await processInvestmentImportRow(item, existing.createdById ?? null)
        if (result.skipped) {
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
        successCount += 1
        processedRows += 1
        logSuccess.push({
          excelRow: item.excelRow,
          srNo: item.srNo,
          date: item.date,
          party: item.title,
          amount: item.amount,
          operation: item.operation,
          siteName: item.partyAlias,
          vendorName: '',
          employeeName: '',
          entryId: result.entryId,
        })
        await importJobRepository.createRows([
          {
            jobId,
            excelRow: item.excelRow,
            status: 'success',
            raw: item.raw,
            createdEntryId: result.entryId,
          },
        ])
      } catch (err) {
        failedCount += 1
        processedRows += 1
        const message = userFacingErrorMessage(
          err,
          'This Investment/UPAD row could not be imported. Please review and try again.',
        )
        logFailed.push({ excelRow: item.excelRow, srNo: item.srNo, status: 'failed', reason: message })
        await importJobRepository.createRows([
          { jobId, excelRow: item.excelRow, status: 'failed', reason: message, raw: item.raw },
        ])
      }
    }

    // --- Loan ---
    for (const item of loanRows) {
      if (await isCancelled(jobId)) {
        await rollbackJobEntries(jobId, rollbackExcelRows)
        await importJobRepository.update(jobId, {
          status: 'cancelled',
          completedAt: new Date(),
          lastError: 'Cancelled by user',
        })
        return
      }
      try {
        const result = await processLoanImportRow(item, existing.createdById ?? null)
        successCount += 1
        processedRows += 1
        logSuccess.push({
          excelRow: item.excelRow,
          srNo: item.srNo,
          date: item.date,
          party: item.title,
          amount: item.amount,
          operation: item.operation,
          siteName: 'Loan',
          vendorName: item.partyName,
          employeeName: '',
          entryId: result.entryId,
        })
        await importJobRepository.createRows([
          {
            jobId,
            excelRow: item.excelRow,
            status: 'success',
            raw: item.raw,
            createdEntryId: result.entryId,
          },
        ])
      } catch (err) {
        failedCount += 1
        processedRows += 1
        const message = userFacingErrorMessage(
          err,
          'This Loan row could not be imported. Please review and try again.',
        )
        logFailed.push({ excelRow: item.excelRow, srNo: item.srNo, status: 'failed', reason: message })
        await importJobRepository.createRows([
          { jobId, excelRow: item.excelRow, status: 'failed', reason: message, raw: item.raw },
        ])
      }
    }

    const toCreate: ValidatedCashImportRow[] = []
    for (const row of cashRows) {
      const isDup = await findCashDbDuplicate(prisma, {
        date: row.date,
        title: row.title,
        amount: row.amount,
      })
      if (isDup) {
        skippedCount += 1
        processedRows += 1
        logFailed.push({
          excelRow: row.excelRow,
          srNo: row.srNo,
          status: 'skipped',
          reason: 'Duplicate already exists in database',
        })
        await importJobRepository.createRows([
          {
            jobId,
            excelRow: row.excelRow,
            status: 'skipped',
            reason: 'Duplicate already exists in database',
            raw: row.raw,
          },
        ])
        continue
      }
      toCreate.push(row)
    }

    toCreate.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1
      return a.excelRow - b.excelRow
    })

    const batchSize = env.IMPORT_BATCH_SIZE
    let runningBalance = 0
    await prisma.$transaction(async (tx) => {
      await lockCashSettings(tx)
      runningBalance = await getCurrentCashBalance(tx)
    })

    for (let i = 0; i < toCreate.length; i += batchSize) {
      if (await isCancelled(jobId)) {
        await rollbackJobEntries(jobId, rollbackExcelRows)
        await importJobRepository.update(jobId, {
          status: 'cancelled',
          completedAt: new Date(),
          lastError: 'Cancelled by user',
        })
        return
      }
      const chunk = toCreate.slice(i, i + batchSize)
      await prisma.$transaction(async (tx) => {
        await lockCashSettings(tx)
        for (const item of chunk) {
          try {
            const entryType = item.operation === 'income' ? 'credit' : 'debit'
            if (entryType === 'debit' && env.ENFORCE_BALANCE_CHECK) {
              if (item.amount > round2(runningBalance) + 0.0001) {
                throw new Error(`Insufficient cash balance (available ${round2(runningBalance)})`)
              }
            }
            const created = await cashEntryService.createImported(
              {
                operation: item.operation,
                date: item.date,
                title: item.title,
                amount: item.amount,
                categoryId: item.categoryId,
                subCategoryIds: item.subCategoryIds,
                siteId: item.siteId,
                refSiteId: item.refSiteId,
                vendorId: item.vendorId,
                paymentByEmployeeId: item.paymentByEmployeeId,
                reference: item.reference,
                notes: item.notes,
                capexOpex: item.capexOpex,
              },
              { tx, createdById: existing.createdById ?? undefined },
            )
            runningBalance = round2(runningBalance + signedAmount(entryType, item.amount))
            successCount += 1
            processedRows += 1
            logSuccess.push({
              excelRow: item.excelRow,
              srNo: item.srNo,
              date: item.date,
              party: item.title,
              amount: item.amount,
              operation: item.operation,
              siteName: item.raw['Site Name'] ?? item.raw.Site ?? '',
              vendorName: item.raw.Contractor ?? '',
              employeeName: item.raw.Paymentor || item.raw.Ref || '',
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
            const message = userFacingErrorMessage(err, 'This row could not be imported. Please review the data and try again.')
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
      await lockCashSettings(tx)
      await recalculateCashSnapshots(tx)
    })

    const status = finalStatus(successCount, failedCount, skippedCount)
    await importJobRepository.update(jobId, {
      status,
      mapping: withoutRetryExcelRows(buildJobMapping(headers)) as unknown as Prisma.InputJsonValue,
      unresolvedMasters: EMPTY_UNRESOLVED_MASTERS as unknown as Prisma.InputJsonValue,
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
      'Cash entry import queue finish',
    )
    await notifyComplete(jobId)
  } catch (err) {
    const message = userFacingErrorMessage(err, 'The import could not be completed. Please try again or contact support.')
    logger.error({ err, jobId }, 'Cash entry import unexpected exception')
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

export function ensureCashEntryImportWorker(): void {
  // Registration is handled by ensureBankEntryImportWorker (shared IMPORT_PROCESS dispatcher).
  if (!workerRegistered) {
    workerRegistered = true
    logger.info('Cash entry import worker available via shared IMPORT_PROCESS handler')
  }
}
