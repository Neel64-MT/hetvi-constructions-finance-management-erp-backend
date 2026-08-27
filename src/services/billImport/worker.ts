import type { ImportJobStatus, Prisma } from '@prisma/client'
import { createHash, randomUUID } from 'node:crypto'
import { logger } from '../../config/logger.js'
import { prisma } from '../../database/prisma.client.js'
import { importJobRepository } from '../../repositories/importJob.repository.js'
import { storedFileRepository } from '../../repositories/storedFile.repository.js'
import { parseDateOnly, round2 } from '../../shared/finance/money.js'
import { billStatusFor } from '../bill/computeBill.js'
import { invalidateDashboardCache } from '../common/cache/index.js'
import { notificationService } from '../common/notification/notification.service.js'
import { type QueueJob } from '../common/queue/jobQueue.js'
import { localStorageProvider } from '../common/storage/localStorageProvider.js'
import {
  loadVendorLookupMaps,
  parseVendorAliasMap,
  resolveImportPartyLinks,
} from './agencyResolve.js'
import { loadSiteLookupMaps, parseSiteAliasMap } from './siteResolve.js'
import { mapBillImportJobDto } from './jobDto.js'
import { readBillRegisterWorkbook } from './reader.js'
import {
  buildBillCombinedImportLog,
  identifyBillImportRaw,
  type BillLogFailRow,
  type BillLogSuccessRow,
} from './report.js'
import {
  BILL_IMPORT_LOG_MODULE,
  type UnresolvedAgenciesBundle,
  type ValidatedBillImportRow,
} from './types.js'
import {
  buildBillImportPartyBillNoIndex,
  checkFileDuplicateBillKeys,
  classifyBillRegisterRow,
} from './validate.js'
import { mapRawToBillRegister } from './mapping.js'
import { userFacingErrorMessage } from '../../shared/errors/userFacingMessage.js'
import { persistedRowsToBillLogs } from './reportFromRows.js'
import {
  filterRowsByExcelRow,
  mergeRetryFields,
  resolveFailedOnlyRetry,
  withoutRetryExcelRows,
} from '../common/import/retryFailedOnly.js'

function failLogFromRaw(
  excelRow: number,
  status: 'failed' | 'skipped',
  reason: string,
  raw: unknown,
  field?: string | null,
): BillLogFailRow {
  const id = identifyBillImportRaw(raw)
  return {
    excelRow,
    status,
    reason,
    field: field ?? undefined,
    party: id.party,
    billNo: id.billNo,
    site: id.site,
    date: id.date,
    total: id.total,
  }
}

function jobLastError(
  status: ImportJobStatus,
  failedCount: number,
  firstReason?: string | null,
): string | null {
  if (status === 'failed') {
    return firstReason
      ? `All rows failed. First error: ${firstReason}`
      : 'All rows failed validation or import'
  }
  if (status === 'partial') {
    return firstReason
      ? `Completed with ${failedCount} failed row(s). First error: ${firstReason}`
      : `Completed with ${failedCount} failed row(s)`
  }
  return null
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

function finalStatus(success: number, failed: number): ImportJobStatus {
  if (failed === 0 && success > 0) return 'completed'
  if (success > 0 && failed > 0) return 'partial'
  if (success === 0 && failed > 0) return 'failed'
  return 'completed'
}

async function isCancelled(jobId: string): Promise<boolean> {
  const job = await importJobRepository.findByIdRaw(jobId)
  return job?.status === 'cancelled'
}

async function notifyComplete(jobId: string): Promise<void> {
  const job = await importJobRepository.findById(jobId)
  if (!job?.createdById) return
  const dto = mapBillImportJobDto(job)
  try {
    await notificationService.enqueue({
      userId: job.createdById,
      channel: 'in_app',
      title:
        job.status === 'needs_master_mapping'
          ? 'Bill import needs mapping'
          : 'Bill import completed',
      body:
        job.status === 'needs_master_mapping'
          ? 'Map unknown Party and Site names to continue'
          : `${dto.successCount} imported, ${dto.failedCount} failed`,
      payload: { type: 'bill_import', jobId: job.id, status: job.status },
    })
  } catch (err) {
    logger.warn({ err, jobId }, 'Failed to enqueue bill import notification')
  }
}

async function persistLogFile(
  jobId: string,
  success: BillLogSuccessRow[],
  failed: BillLogFailRow[],
  uploadedById?: string | null,
): Promise<void> {
  const { buffer, filename } = await buildBillCombinedImportLog({ success, failed })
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
    module: BILL_IMPORT_LOG_MODULE,
  })
  await importJobRepository.update(jobId, { logFile: { connect: { id: file.id } } })
}

async function rollbackJobBills(jobId: string, excelRows?: number[] | null): Promise<void> {
  const successRows = await prisma.importJobRow.findMany({
    where: {
      jobId,
      status: 'success',
      createdEntryId: { not: null },
      ...(excelRows?.length ? { excelRow: { in: excelRows } } : {}),
    },
    select: { createdEntryId: true },
  })
  const billIds = successRows.map((r) => r.createdEntryId).filter((id): id is string => Boolean(id))
  if (!billIds.length) return
  const now = new Date()
  await prisma.$transaction(async (tx) => {
    await tx.billSettlement.updateMany({
      where: { billId: { in: billIds }, deletedAt: null },
      data: { deletedAt: now },
    })
    await tx.bill.updateMany({ where: { id: { in: billIds } }, data: { deletedAt: now } })
  })
  await prisma.importJobRow.deleteMany({
    where: excelRows?.length ? { jobId, excelRow: { in: excelRows } } : { jobId },
  })
}

async function createBillFromImport(
  row: ValidatedBillImportRow,
  createdById: string | null,
  tx: Prisma.TransactionClient,
): Promise<string> {
  const { math } = row
  let remaining = math.initialDueAmount
  if (row.receivedAmount != null && row.receivedAmount > 0) {
    remaining = round2(math.initialDueAmount - row.receivedAmount)
  }
  const status = billStatusFor(math.initialDueAmount, remaining)

  const bill = await tx.bill.create({
    data: {
      direction: 'inward',
      date: parseDateOnly(row.date),
      billNumber: row.billNumber,
      reference: row.reference || null,
      agencyId: row.agencyId,
      districtId: row.districtId,
      siteName: row.siteName || null,
      itemName: row.itemName || null,
      netAmount: row.netAmount,
      gstPercent: row.gstPercent,
      gstAmount: math.gstAmount,
      totalAmount: math.totalAmount,
      commissionPercent: row.commissionPercent,
      commissionAmount: math.commissionAmount,
      commissionBase: 'total',
      tdsPercent: 0,
      tdsAmount: math.tdsAmount,
      billKind: 'purchase',
      initialDueAmount: math.initialDueAmount,
      remainingAmount: remaining,
      status,
      createdById,
    },
  })

  if (row.paidAmount != null && row.paidAmount > 0) {
    await tx.billSettlement.create({
      data: {
        billId: bill.id,
        settlementKind: 'paid',
        date: parseDateOnly(row.paymentDate ?? row.date),
        title: `Paid — Bill ${row.billNumber}`,
        amount: row.paidAmount,
        mode: 'cash',
      },
    })
  }

  if (row.receivedAmount != null && row.receivedAmount > 0) {
    await tx.billSettlement.create({
      data: {
        billId: bill.id,
        settlementKind: 'received',
        date: parseDateOnly(row.receiveDate ?? row.date),
        title: `Received — Bill ${row.billNumber}`,
        amount: row.receivedAmount,
        mode: 'cash',
      },
    })
  }

  return bill.id
}

export async function processBillImport(job: QueueJob): Promise<void> {
  const jobId = String(job.payload.jobId ?? '')
  if (!jobId) return

  const existing = await importJobRepository.findById(jobId)
  if (!existing) return
  if (existing.status === 'cancelled') return
  if (['completed', 'partial', 'failed'].includes(existing.status)) return
  if (existing.status === 'needs_master_mapping' && !job.payload.resume) return

  const { failedOnly, retryExcelRows } = resolveFailedOnlyRetry(
    existing.mapping,
    job.payload as Record<string, unknown>,
  )
  const rollbackExcelRows = failedOnly ? retryExcelRows : null

  const logSuccess: BillLogSuccessRow[] = []
  const logFailed: BillLogFailRow[] = []

  if (failedOnly && retryExcelRows?.length) {
    await importJobRepository.deleteRowsForExcelRows(jobId, retryExcelRows)
    const kept = await importJobRepository.listAllRows(jobId)
    const seeded = persistedRowsToBillLogs(kept)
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
    const { headerRow, rows: rawRows } = await readBillRegisterWorkbook(buffer)
    const rowsToProcess = filterRowsByExcelRow(rawRows, failedOnly ? retryExcelRows : null)

    const mappedPreview = rawRows.map(mapRawToBillRegister)
    const partyBillNoIndex = buildBillImportPartyBillNoIndex(mappedPreview)
    const dupErr = checkFileDuplicateBillKeys(mappedPreview)
    if (dupErr) {
      await importJobRepository.update(jobId, {
        status: 'failed',
        totalRows: rawRows.length,
        percent: 100,
        completedAt: new Date(),
        lastError: dupErr,
      })
      logFailed.push({ excelRow: 0, status: 'failed', reason: dupErr })
      await persistLogFile(jobId, logSuccess, logFailed, existing.createdById)
      await notifyComplete(jobId)
      return
    }

    const mapping = parseMapping(existing.mapping)
    const aliasMap = parseVendorAliasMap({ vendorAliases: mapping.vendorAliases })
    const siteAliasMap = parseSiteAliasMap({ siteAliases: mapping.siteAliases })
    const [masters, siteMaps] = await Promise.all([
      loadVendorLookupMaps(aliasMap),
      loadSiteLookupMaps(siteAliasMap),
    ])

    const dbBills = await prisma.bill.findMany({
      where: { deletedAt: null },
      select: { billNumber: true },
    })
    const existingBillNumbers = new Set(dbBills.map((b) => b.billNumber.trim().toLowerCase()))

    const unresolved = new Map<string, UnresolvedAgenciesBundle['agencies'][number]>()
    const unresolvedSites = new Map<string, UnresolvedAgenciesBundle['sites'][number]>()
    const pendingOk: ValidatedBillImportRow[] = []

    for (const raw of rowsToProcess) {
      const outcome = classifyBillRegisterRow({
        raw,
        vendorMaps: masters,
        siteMaps,
        existingBillNumbers,
        unresolvedVendors: unresolved,
        unresolvedSites,
        partyBillNoIndex,
      })
      if (outcome.kind === 'needsMasters') continue
      if (outcome.kind === 'fail') {
        logFailed.push(
          failLogFromRaw(outcome.excelRow, 'failed', outcome.reason, outcome.raw, outcome.field),
        )
        await prisma.importJobRow.create({
          data: {
            jobId,
            excelRow: outcome.excelRow,
            status: 'failed',
            reason: outcome.reason,
            field: outcome.field,
            raw: outcome.raw as object,
          },
        })
        continue
      }
      if (outcome.kind === 'skip') {
        logFailed.push(failLogFromRaw(outcome.excelRow, 'skipped', outcome.reason, outcome.raw))
        await prisma.importJobRow.create({
          data: {
            jobId,
            excelRow: outcome.excelRow,
            status: 'skipped',
            reason: outcome.reason,
            raw: outcome.raw as object,
          },
        })
        continue
      }
      pendingOk.push(outcome.value)
      existingBillNumbers.add(outcome.value.billNumber.trim().toLowerCase())
    }

    if (unresolved.size > 0 || unresolvedSites.size > 0) {
      const bundle: UnresolvedAgenciesBundle = {
        agencies: [...unresolved.values()],
        sites: [...unresolvedSites.values()],
      }
      const parts: string[] = []
      if (bundle.agencies.length) parts.push(`${bundle.agencies.length} party name(s)`)
      if (bundle.sites.length) parts.push(`${bundle.sites.length} site name(s)`)
      await importJobRepository.update(jobId, {
        status: 'needs_master_mapping',
        totalRows: rawRows.length,
        unresolvedMasters: bundle as unknown as Prisma.InputJsonValue,
        mapping: mergeRetryFields(
          {
            headerRow,
            vendorAliases: mapping.vendorAliases,
            siteAliases: mapping.siteAliases,
          },
          existing.mapping,
        ) as unknown as Prisma.InputJsonValue,
        successCount: logSuccess.length,
        failedCount: logFailed.filter((r) => r.status === 'failed').length,
        skippedCount: logFailed.filter((r) => r.status === 'skipped').length,
        lastError: `${parts.join(' and ')} need mapping`,
      })
      await notifyComplete(jobId)
      return
    }

    let successCount = logSuccess.length
    let failedCount = logFailed.filter((r) => r.status === 'failed').length
    let skippedCount = logFailed.filter((r) => r.status === 'skipped').length
    const createdById = existing.createdById

    for (const row of pendingOk) {
      if (await isCancelled(jobId)) {
        await rollbackJobBills(jobId, rollbackExcelRows)
        await importJobRepository.update(jobId, {
          status: 'cancelled',
          completedAt: new Date(),
          lastError: 'Cancelled by user',
        })
        return
      }
      try {
        const party = await resolveImportPartyLinks(row)
        const billId = await prisma.$transaction(async (tx) =>
          createBillFromImport({ ...row, agencyId: party.agencyId, districtId: party.districtId ?? null }, createdById, tx),
        )
        successCount += 1
        logSuccess.push({
          excelRow: row.excelRow,
          party: row.partyName,
          billNumber: row.billNumber,
          date: row.date,
          total: row.totalAmount,
          billId,
        })
        await prisma.importJobRow.create({
          data: {
            jobId,
            excelRow: row.excelRow,
            status: 'success',
            raw: row.cells as object,
            createdEntryId: billId,
          },
        })
      } catch (err) {
        failedCount += 1
        const reason = userFacingErrorMessage(err, 'This bill row could not be imported. Please review the data and try again.')
        logFailed.push(failLogFromRaw(row.excelRow, 'failed', reason, row.cells))
        await prisma.importJobRow.create({
          data: {
            jobId,
            excelRow: row.excelRow,
            status: 'failed',
            reason,
            raw: row.cells as object,
          },
        })
      }
    }

    const status = finalStatus(successCount, failedCount)
    const firstFailReason = logFailed.find((r) => r.status === 'failed')?.reason
    await importJobRepository.update(jobId, {
      status,
      totalRows: rawRows.length,
      processedRows: rawRows.length,
      successCount,
      failedCount,
      skippedCount,
      percent: 100,
      completedAt: new Date(),
      lastError: jobLastError(status, failedCount, firstFailReason),
      mapping: withoutRetryExcelRows({
        headerRow,
        vendorAliases: mapping.vendorAliases,
        siteAliases: mapping.siteAliases,
      }) as unknown as Prisma.InputJsonValue,
    })
    await persistLogFile(jobId, logSuccess, logFailed, existing.createdById)
    await invalidateDashboardCache()
    await notifyComplete(jobId)
  } catch (err) {
    const message = userFacingErrorMessage(err, 'The bill import could not be completed. Please try again or contact support.')
    logger.error({ err, jobId }, 'Bill import unexpected exception')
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
