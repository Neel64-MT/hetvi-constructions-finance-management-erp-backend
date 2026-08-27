import type { ImportJobStatus, Prisma } from '@prisma/client'
import { createHash, randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'
import { logger } from '../../config/logger.js'
import { prisma } from '../../database/prisma.client.js'
import { importJobRepository } from '../../repositories/importJob.repository.js'
import { storedFileRepository } from '../../repositories/storedFile.repository.js'
import { parseDateOnly, round2, signedAmount, decimalToNumber } from '../../shared/finance/money.js'
import { billStatusFor, computeBill } from '../bill/computeBill.js'
import { bankEntryService } from '../bankEntry.service.js'
import { bankEntryRepository } from '../../repositories/bankEntry.repository.js'
import { cashEntryRepository } from '../../repositories/cashEntry.repository.js'
import { financeTransferRepository } from '../../repositories/financeTransfer.repository.js'
import {
  getCurrentBankBalance,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
  assertBankDebitAllowed,
} from '../finance/balance.service.js'
import { invalidateDashboardCache } from '../common/cache/index.js'
import { notificationService } from '../common/notification/notification.service.js'
import { getJobQueue } from '../common/queue/index.js'
import { JOB_TYPES, type QueueJob } from '../common/queue/jobQueue.js'
import { localStorageProvider } from '../common/storage/localStorageProvider.js'
import { loadBankResolutionMaps } from './bankResolve.js'
import { mapImportJobDto } from './jobDto.js'
import { readSheet1Workbook } from './reader.js'
import { buildCombinedImportLog, persistedRowsToBankLogs, type LogFailRow, type LogSuccessRow } from './report.js'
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
  type UnresolvedVendorAlias,
  type UnresolvedSecondarySiteAlias,
  type UnresolvedCategoryAlias,
  type UnresolvedSubCategoryAlias,
  type UnresolvedInvestorAlias,
  type ValidatedImportRow,
  type ValidatedBankRow,
  type ValidatedLoanRow,
  type ValidatedInvestmentImportRow,
  type ValidatedSecondaryRow,
  type ValidatedTrfRow,
} from './types.js'
import {
  parseCategoryAliasMap,
  parseSubCategoryAliasMap,
} from './categoryResolve.js'
import { parseInvestorAliasMap } from './investorResolve.js'
import { processInvestmentImportRow } from './investmentImport.js'
import { investmentService } from '../investment.service.js'
import {
  loadVendorLookupMaps,
  parseVendorAliasMap,
  resolveImportPartyLinks,
} from '../billImport/agencyResolve.js'
import { processLoanImportRow } from './loanImport.js'
import { processCashEntryImport } from '../cashEntryImport/worker.js'
import { processBillImport } from '../billImport/worker.js'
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
    ignoredColumns: [...SHEET1_IGNORED_STORAGE_COLUMNS],
    warnings: [...SHEET1_MAPPING_WARNINGS],
  }
}

function mappingForPause(
  headers: string[],
  extra: Record<string, unknown>,
  existingMapping: unknown,
) {
  return mergeRetryFields({ ...buildJobMapping(headers), ...extra }, existingMapping)
}

let workerRegistered = false

async function loadMasters(vendorAliasMap: Record<string, string> = {}): Promise<MasterLookupMaps> {
  const [
    categories,
    subCategories,
    bankMaps,
    vendorMaps,
    sites,
    siteAliases,
    secondarySites,
    activeLoans,
    investors,
  ] =
    await Promise.all([
    prisma.category.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
    }),
    prisma.subCategory.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, categoryId: true },
    }),
    loadBankResolutionMaps(),
    loadVendorLookupMaps(vendorAliasMap),
    prisma.site.findMany({
      where: { deletedAt: null, parentSiteId: null, status: 'active' },
      select: { id: true, name: true },
    }),
    prisma.siteAlias.findMany({ select: { alias: true, siteId: true } }),
    prisma.secondarySite.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true, siteId: true, site: { select: { name: true } } },
    }),
    prisma.loan.findMany({
      where: { deletedAt: null, status: 'active' },
      select: {
        id: true,
        title: true,
        loanType: true,
        vendorId: true,
        agencyId: true,
      },
      orderBy: [{ loanDate: 'desc' }, { createdAt: 'desc' }],
    }),
    prisma.investor.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true },
    }),
  ])

  const sitesById = new Map(sites.map((s) => [s.id, s]))
  const sitesByName = new Map<string, { id: string; name: string }>()
  for (const row of sites) {
    const key = row.name.trim().toLowerCase()
    if (key && !sitesByName.has(key)) sitesByName.set(key, { id: row.id, name: row.name })
  }
  for (const alias of siteAliases) {
    const key = alias.alias.trim().toLowerCase()
    const site = sitesById.get(alias.siteId)
    if (key && site && !sitesByName.has(key)) {
      sitesByName.set(key, { id: site.id, name: site.name })
    }
  }

  const secondarySitesByName = new Map<string, { id: string; siteId: string; mainSiteName: string }>()
  const secondarySitesById = new Map<string, { id: string; siteId: string; mainSiteName: string }>()
  const nameCounts = new Map<string, number>()
  for (const row of secondarySites) {
    const key = row.name.trim().toLowerCase()
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1)
    const value = { id: row.id, siteId: row.siteId, mainSiteName: row.site.name }
    secondarySitesById.set(row.id, value)
  }
  for (const row of secondarySites) {
    const key = row.name.trim().toLowerCase()
    if ((nameCounts.get(key) ?? 0) !== 1) continue
    secondarySitesByName.set(key, {
      id: row.id,
      siteId: row.siteId,
      mainSiteName: row.site.name,
    })
  }

  return {
    categoriesByName: new Map(categories.map((c) => [c.name.trim().toLowerCase(), c])),
    subCategoriesByKey: new Map(
      subCategories.map((s) => [`${s.categoryId}::${s.name.trim().toLowerCase()}`, s]),
    ),
    banksByName: bankMaps.banksByName,
    aliasesByName: bankMaps.aliasesByName,
    vendorMaps,
    sitesByName,
    secondarySitesByName,
    secondarySitesById,
    activeLoans: activeLoans.map((l) => ({
      id: l.id,
      title: l.title,
      loanType: l.loanType,
      vendorId: l.vendorId,
      agencyId: l.agencyId,
    })),
    investorsByName: new Map(
      investors.map((i) => [i.name.trim().toLowerCase(), { id: i.id, name: i.name }]),
    ),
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
  if (job.status === 'needs_bank_mapping') return
  if (job.status === 'needs_master_mapping') return
  if (job.status === 'needs_category_mapping') return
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

  const entries = await prisma.bankEntry.findMany({
    where: { id: { in: entryIds }, deletedAt: null },
    select: { id: true, bankId: true },
  })
  const bankIds = [...new Set(entries.map((e) => e.bankId))]

  const cashEntries = await prisma.cashEntry.findMany({
    where: { id: { in: entryIds }, deletedAt: null, source: 'investment' },
    select: { id: true, amount: true, entryType: true, investmentId: true },
  })

  await prisma.$transaction(async (tx) => {
    for (const bankId of bankIds) await lockBankRow(tx, bankId)
    if (cashEntries.length) await lockCashSettings(tx)

    if (entries.length) {
      await tx.bankEntry.updateMany({
        where: { id: { in: entryIds } },
        data: { deletedAt: new Date() },
      })
      for (const bankId of bankIds) await recalculateBankSnapshots(tx, bankId)
    }

    if (cashEntries.length) {
      const now = new Date()
      const cashIds = cashEntries.map((c) => c.id)
      await tx.investmentTransaction.updateMany({
        where: { linkedCashEntryId: { in: cashIds }, deletedAt: null },
        data: { deletedAt: now },
      })
      await tx.cashEntry.updateMany({
        where: { id: { in: cashIds } },
        data: { deletedAt: now },
      })

      const depositByInvestment = new Map<string, number>()
      for (const cash of cashEntries) {
        if (cash.entryType !== 'credit' || !cash.investmentId) continue
        const add = decimalToNumber(cash.amount)
        depositByInvestment.set(
          cash.investmentId,
          round2((depositByInvestment.get(cash.investmentId) ?? 0) + add),
        )
      }
      for (const [investmentId, depositSum] of depositByInvestment) {
        const inv = await tx.investment.findFirst({ where: { id: investmentId, deletedAt: null } })
        if (!inv) continue
        const nextAmount = round2(Math.max(0, decimalToNumber(inv.investmentAmount) - depositSum))
        await tx.investment.update({
          where: { id: investmentId },
          data: { investmentAmount: nextAmount },
        })
      }
      const investmentIds = [
        ...new Set(
          cashEntries.map((c) => c.investmentId).filter((id): id is string => Boolean(id)),
        ),
      ]
      for (const investmentId of investmentIds) {
        await investmentService.recomputeFold(investmentId, tx)
      }
      await recalculateCashSnapshots(tx)
    }
  })
  await prisma.importJobRow.deleteMany({
    where: excelRows?.length ? { jobId, excelRow: { in: excelRows } } : { jobId },
  })
}

/**
 * Create a Bill from a Secondary row. Commission is left at 0 so the user
 * can enter it later on the bill. P&L only picks up commission after that.
 */
async function createSecondaryBillFromImport(
  row: ValidatedSecondaryRow,
  agencyId: string,
  districtId: string | null,
  mainSiteName: string | null,
  createdById: string | null,
  tx: Prisma.TransactionClient,
): Promise<string> {
  const netAmount = round2(row.amount)
  const math = computeBill({
    netAmount,
    gstPercent: 0,
    commissionPercent: 0,
    tdsPercent: 0,
    commissionBase: 'total',
  })
  const status = billStatusFor(math.initialDueAmount, math.initialDueAmount)
  const bill = await tx.bill.create({
    data: {
      direction: 'inward',
      date: parseDateOnly(row.date),
      billNumber: `BNK-SEC-${row.date}-${row.srNo || row.excelRow}`,
      reference: null,
      agencyId,
      districtId,
      siteName: mainSiteName || row.siteName?.trim() || null,
      itemName: row.particular || row.detailsT || null,
      netAmount,
      gstPercent: 0,
      gstAmount: math.gstAmount,
      totalAmount: math.totalAmount,
      commissionPercent: 0,
      commissionAmount: math.commissionAmount,
      commissionBase: 'total',
      tdsPercent: 0,
      tdsAmount: math.tdsAmount,
      billKind: 'purchase',
      initialDueAmount: math.initialDueAmount,
      remainingAmount: math.initialDueAmount,
      status,
      createdById,
    },
  })
  return bill.id
}

/**
 * Create a bank↔cash transfer from a TRF row.
 * income → cashToBank (bank credit, cash debit)
 * expense → bankToCash (bank debit, cash credit)
 */
async function createTrfTransferFromImport(
  row: ValidatedTrfRow,
  bankId: string,
  createdById: string | null,
  tx: Prisma.TransactionClient,
  runningBankBalance: number,
): Promise<{ bankEntryId: string; newBankBalance: number }> {
  const amount = round2(row.amount)
  const title = row.title.slice(0, 255) || 'Bank import transfer'

  if (row.operation === 'expense') {
    // bankToCash: bank debit, cash credit
    await assertBankDebitAllowed(tx, bankId, amount)

    const transfer = await financeTransferRepository.create(
      {
        kind: 'bank_to_cash',
        date: parseDateOnly(row.date),
        amount,
        reference: row.reference?.trim() || null,
        notes: null,
        bank: { connect: { id: bankId } },
        createdBy: createdById ? { connect: { id: createdById } } : undefined,
      },
      tx,
    )

    const bankEntry = await bankEntryRepository.create(
      {
        date: parseDateOnly(row.date),
        title,
        entryType: 'debit',
        amount,
        entryClass: 'transfer',
        flowType: null,
        bank: { connect: { id: bankId } },
        reference: row.reference?.trim() || null,
        notes: null,
        source: 'transfer',
        transfer: { connect: { id: transfer.id } },
        previousBalance: 0,
        balanceAfter: 0,
        createdBy: createdById ? { connect: { id: createdById } } : undefined,
      },
      tx,
    )

    const cashEntry = await cashEntryRepository.create(
      {
        date: parseDateOnly(row.date),
        title,
        entryType: 'credit',
        amount,
        entryClass: 'transfer',
        flowType: null,
        reference: row.reference?.trim() || null,
        notes: null,
        source: 'transfer',
        transfer: { connect: { id: transfer.id } },
        linkedBank: { connect: { id: bankEntry.id } },
        previousBalance: 0,
        balanceAfter: 0,
        createdBy: createdById ? { connect: { id: createdById } } : undefined,
      },
      tx,
    )

    await bankEntryRepository.update(
      bankEntry.id,
      { linkedCash: { connect: { id: cashEntry.id } } },
      tx,
    )

    return {
      bankEntryId: bankEntry.id,
      newBankBalance: round2(runningBankBalance - amount),
    }
  } else {
    // cashToBank: bank credit, cash debit
    const transfer = await financeTransferRepository.create(
      {
        kind: 'cash_to_bank',
        date: parseDateOnly(row.date),
        amount,
        reference: row.reference?.trim() || null,
        notes: null,
        bank: { connect: { id: bankId } },
        createdBy: createdById ? { connect: { id: createdById } } : undefined,
      },
      tx,
    )

    const bankEntry = await bankEntryRepository.create(
      {
        date: parseDateOnly(row.date),
        title,
        entryType: 'credit',
        amount,
        entryClass: 'transfer',
        flowType: null,
        bank: { connect: { id: bankId } },
        reference: row.reference?.trim() || null,
        notes: null,
        source: 'transfer',
        transfer: { connect: { id: transfer.id } },
        previousBalance: 0,
        balanceAfter: 0,
        createdBy: createdById ? { connect: { id: createdById } } : undefined,
      },
      tx,
    )

    const cashEntry = await cashEntryRepository.create(
      {
        date: parseDateOnly(row.date),
        title,
        entryType: 'debit',
        amount,
        entryClass: 'transfer',
        flowType: null,
        reference: row.reference?.trim() || null,
        notes: null,
        source: 'transfer',
        transfer: { connect: { id: transfer.id } },
        linkedBank: { connect: { id: bankEntry.id } },
        previousBalance: 0,
        balanceAfter: 0,
        createdBy: createdById ? { connect: { id: createdById } } : undefined,
      },
      tx,
    )

    await bankEntryRepository.update(
      bankEntry.id,
      { linkedCash: { connect: { id: cashEntry.id } } },
      tx,
    )

    return {
      bankEntryId: bankEntry.id,
      newBankBalance: round2(runningBankBalance + amount),
    }
  }
}

/**
 * Resolve the main site name for a secondary site name.
 * Looks up secondary_sites → parent site name.
 */
async function resolveMainSiteName(secondarySiteName: string): Promise<string | null> {
  if (!secondarySiteName.trim()) return null
  try {
    const ss = await prisma.secondarySite.findFirst({
      where: {
        deletedAt: null,
        status: 'active',
        name: { equals: secondarySiteName.trim(), mode: 'insensitive' },
      },
      select: { site: { select: { name: true } } },
    })
    return ss?.site.name ?? null
  } catch {
    return null
  }
}

/** Parse stored vendor alias mapping from job mapping JSON. */
function parseStoredVendorAliases(raw: unknown): Record<string, string> {
  return parseVendorAliasMap(raw)
}

function parseSecondarySiteAliasMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {}
  const o = raw as { secondarySiteAliases?: Record<string, string> }
  if (!o.secondarySiteAliases || typeof o.secondarySiteAliases !== 'object') return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(o.secondarySiteAliases)) {
    if (typeof v === 'string' && v) out[k.trim().toLowerCase()] = v
  }
  return out
}

function applySecondarySiteAliases(
  masters: MasterLookupMaps,
  aliases: Record<string, string>,
): void {
  for (const [alias, id] of Object.entries(aliases)) {
    const row = masters.secondarySitesById.get(id)
    if (row) masters.secondarySitesByName.set(alias, row)
  }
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
  if (
    (existing.status === 'needs_bank_mapping' ||
      existing.status === 'needs_master_mapping' ||
      existing.status === 'needs_category_mapping') &&
    !job.payload.resume
  ) {
    logger.info({ jobId }, 'Waiting for mapping — skip')
    return
  }

  const { failedOnly, retryExcelRows } = resolveFailedOnlyRetry(
    existing.mapping,
    job.payload as Record<string, unknown>,
  )
  const rollbackExcelRows = failedOnly ? retryExcelRows : null

  const logSuccess: LogSuccessRow[] = []
  const logFailed: LogFailRow[] = []

  if (failedOnly && retryExcelRows?.length) {
    await importJobRepository.deleteRowsForExcelRows(jobId, retryExcelRows)
    const kept = await importJobRepository.listAllRows(jobId)
    const seeded = persistedRowsToBankLogs(kept)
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
    const { headers, rows: rawRows } = await readSheet1Workbook(buffer)
    const rowsToProcess = filterRowsByExcelRow(rawRows, failedOnly ? retryExcelRows : null)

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

    // Load vendor aliases from job mapping (populated after vendor mapping step)
    const storedMapping = (existing.mapping ?? {}) as Record<string, unknown>
    const storedVendorAliases = parseStoredVendorAliases(storedMapping)
    const storedSecondaryAliases = parseSecondarySiteAliasMap(storedMapping)
    const storedCategoryAliases = parseCategoryAliasMap(storedMapping)
    const storedSubCategoryAliases = parseSubCategoryAliasMap(storedMapping)
    const storedInvestorAliases = parseInvestorAliasMap(storedMapping)

    const masters = await loadMasters(storedVendorAliases)
    applySecondarySiteAliases(masters, storedSecondaryAliases)
    const fileDupKeys = new Set<string>()
    const pendingOk: ValidatedImportRow[] = []
    const unresolvedBankMap = new Map<string, UnresolvedBankAlias>()
    const unresolvedVendorMap = new Map<string, UnresolvedVendorAlias>()
    const unresolvedSecondaryMap = new Map<string, UnresolvedSecondarySiteAlias>()
    const unresolvedCategoryMap = new Map<string, UnresolvedCategoryAlias>()
    const unresolvedSubCategoryMap = new Map<string, UnresolvedSubCategoryAlias>()
    const unresolvedInvestorMap = new Map<string, UnresolvedInvestorAlias>()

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

      const outcome = classifySheet1Row(
        raw,
        masters,
        fileDupKeys,
        unresolvedBankMap,
        unresolvedVendorMap,
        unresolvedSecondaryMap,
        unresolvedCategoryMap,
        unresolvedSubCategoryMap,
        storedCategoryAliases,
        storedSubCategoryAliases,
        unresolvedInvestorMap,
        storedInvestorAliases,
      )
      if (outcome.kind === 'ignore') {
        // Opening balance / summary rows — advance progress only; omit from skip counts and import log
        processedRows += 1
        continue
      }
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

      pendingOk.push(outcome.value)
    }

    // --- Phase 1: Pause for bank mapping ---
    if (unresolvedBankMap.size > 0) {
      const unresolved = [...unresolvedBankMap.values()]
      const unresolvedVendors = [...unresolvedVendorMap.values()]
      await importJobRepository.update(jobId, {
        status: 'needs_bank_mapping',
        mapping: mappingForPause(
          headers,
          {
            vendorAliases: storedVendorAliases,
            secondarySiteAliases: storedSecondaryAliases,
            categoryAliases: storedCategoryAliases,
            subCategoryAliases: storedSubCategoryAliases,
            investorAliases: storedInvestorAliases,
            unresolvedVendors,
            unresolvedSecondarySites: [...unresolvedSecondaryMap.values()],
            unresolvedInvestors: [...unresolvedInvestorMap.values()],
          },
          existing.mapping,
        ) as unknown as Prisma.InputJsonValue,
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

    // --- Phase 2: Pause for vendor / secondary-site / investor mapping ---
    if (
      unresolvedVendorMap.size > 0 ||
      unresolvedSecondaryMap.size > 0 ||
      unresolvedInvestorMap.size > 0
    ) {
      const unresolvedVendors = [...unresolvedVendorMap.values()]
      const unresolvedSecondarySites = [...unresolvedSecondaryMap.values()]
      const unresolvedInvestors = [...unresolvedInvestorMap.values()]
      const parts: string[] = []
      if (unresolvedVendors.length) parts.push(`${unresolvedVendors.length} Party Name(s)`)
      if (unresolvedSecondarySites.length) parts.push(`${unresolvedSecondarySites.length} secondary site(s)`)
      if (unresolvedInvestors.length) parts.push(`${unresolvedInvestors.length} Investor Party Name(s)`)
      await importJobRepository.update(jobId, {
        status: 'needs_master_mapping',
        mapping: mappingForPause(
          headers,
          {
            vendorAliases: storedVendorAliases,
            secondarySiteAliases: storedSecondaryAliases,
            categoryAliases: storedCategoryAliases,
            subCategoryAliases: storedSubCategoryAliases,
            investorAliases: storedInvestorAliases,
            unresolvedVendors,
            unresolvedSecondarySites,
            unresolvedInvestors,
          },
          existing.mapping,
        ) as unknown as Prisma.InputJsonValue,
        unresolvedBanks: [] as unknown as Prisma.InputJsonValue,
        totalRows: rawRows.length,
        processedRows,
        successCount,
        failedCount,
        skippedCount,
        percent: computePercent(processedRows, rawRows.length),
        lastError: `${parts.join(' and ')} need mapping`,
        completedAt: null,
      })
      logger.info(
        {
          jobId,
          unresolvedVendors: unresolvedVendors.length,
          unresolvedSecondarySites: unresolvedSecondarySites.length,
          unresolvedInvestors: unresolvedInvestors.length,
        },
        'Import paused for master mapping',
      )
      await notifyComplete(jobId)
      return
    }

    // --- Phase 3: Pause for expense category / sub-category mapping ---
    if (unresolvedCategoryMap.size > 0 || unresolvedSubCategoryMap.size > 0) {
      const unresolvedCategories = [...unresolvedCategoryMap.values()]
      const unresolvedSubCategories = [...unresolvedSubCategoryMap.values()]
      const parts: string[] = []
      if (unresolvedCategories.length) parts.push(`${unresolvedCategories.length} Expense Category value(s)`)
      if (unresolvedSubCategories.length) parts.push(`${unresolvedSubCategories.length} Expense Sub Category value(s)`)
      await importJobRepository.update(jobId, {
        status: 'needs_category_mapping',
        mapping: mappingForPause(
          headers,
          {
            vendorAliases: storedVendorAliases,
            secondarySiteAliases: storedSecondaryAliases,
            categoryAliases: storedCategoryAliases,
            subCategoryAliases: storedSubCategoryAliases,
            investorAliases: storedInvestorAliases,
            unresolvedCategories,
            unresolvedSubCategories,
          },
          existing.mapping,
        ) as unknown as Prisma.InputJsonValue,
        unresolvedBanks: [] as unknown as Prisma.InputJsonValue,
        totalRows: rawRows.length,
        processedRows,
        successCount,
        failedCount,
        skippedCount,
        percent: computePercent(processedRows, rawRows.length),
        lastError: `${parts.join(' and ')} need mapping`,
        completedAt: null,
      })
      logger.info(
        {
          jobId,
          unresolvedCategories: unresolvedCategories.length,
          unresolvedSubCategories: unresolvedSubCategories.length,
        },
        'Import paused for category mapping',
      )
      await notifyComplete(jobId)
      return
    }

    // All resolved — separate rows by kind
    const bankRows: ValidatedBankRow[] = []
    const secondaryRows: ValidatedSecondaryRow[] = []
    const trfRows: ValidatedTrfRow[] = []
    const loanRows: ValidatedLoanRow[] = []
    const investmentRows: ValidatedInvestmentImportRow[] = []

    for (const item of pendingOk) {
      if (item.kind === 'bank') bankRows.push(item)
      else if (item.kind === 'secondary') secondaryRows.push(item)
      else if (item.kind === 'trf') trfRows.push(item)
      else if (item.kind === 'loan') loanRows.push(item)
      else if (item.kind === 'investment') investmentRows.push(item)
    }

    investmentRows.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1
      return a.excelRow - b.excelRow
    })

    // --- Process Investment / Investor / UPAD → Investment module + Bank ledger ---
    for (const item of investmentRows) {
      if (await isCancelled(jobId)) {
        await rollbackJobEntries(jobId, rollbackExcelRows)
        await importJobRepository.update(jobId, { status: 'cancelled', completedAt: new Date(), lastError: 'Cancelled by user' })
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
          bankType: item.bankType ?? 'Cash',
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
          'This Investment/UPAD row could not be imported. Please review Party Name and remaining investment, then try again.',
        )
        logFailed.push({ excelRow: item.excelRow, srNo: item.srNo, status: 'failed', reason: message })
        await importJobRepository.createRows([
          { jobId, excelRow: item.excelRow, status: 'failed', reason: message, raw: item.raw },
        ])
      }
    }

    // --- Process Loan → Loan register + linked bank entry ---
    for (const item of loanRows) {
      if (await isCancelled(jobId)) {
        await rollbackJobEntries(jobId, rollbackExcelRows)
        await importJobRepository.update(jobId, { status: 'cancelled', completedAt: new Date(), lastError: 'Cancelled by user' })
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
          bankType: item.bankType,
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
        const message = userFacingErrorMessage(err, 'This loan row could not be imported. Please review Party Name and Bank Type, then try again.')
        logFailed.push({ excelRow: item.excelRow, srNo: item.srNo, status: 'failed', reason: message })
        await importJobRepository.createRows([
          { jobId, excelRow: item.excelRow, status: 'failed', reason: message, raw: item.raw },
        ])
      }
    }

    // --- Process Secondary → BankEntry (with parent site) + Bill ---
    for (const item of secondaryRows) {
      if (await isCancelled(jobId)) {
        await rollbackJobEntries(jobId, rollbackExcelRows)
        await importJobRepository.update(jobId, { status: 'cancelled', completedAt: new Date(), lastError: 'Cancelled by user' })
        return
      }

      try {
        const bankId = item.bankId
        if (!bankId) {
          throw new Error(`Bank Type "${item.bankType}" not resolved`)
        }
        const mainSiteName = item.mainSiteName ?? (await resolveMainSiteName(item.siteName))
        const party = await resolveImportPartyLinks({
          vendorId: item.vendorId,
          agencyId: item.agencyId,
          partyName: item.title,
        })
        const notes = item.detailsT ? `Subtitle: ${item.detailsT}` : undefined

        const { bankEntryId } = await prisma.$transaction(async (tx) => {
          await lockBankRow(tx, bankId)
          const balance = await getCurrentBankBalance(tx, bankId)
          const bank = await tx.bank.findFirst({ where: { id: bankId, deletedAt: null } })
          const ccLimit = bank?.ccLimit != null ? bank.ccLimit.toNumber() : 0
          if (item.amount > round2(balance + ccLimit) + 0.0001) {
            throw new Error(`Insufficient bank balance (available ${round2(balance + ccLimit)})`)
          }

          const created = await bankEntryService.createImported(
            {
              operation: 'expense',
              date: item.date,
              title: item.title,
              amount: item.amount,
              bankId,
              vendorId: party.vendorId,
              agencyId: party.agencyId,
              districtId: party.districtId ?? undefined,
              siteId: item.siteId,
              refSiteId: item.secondarySiteId,
              notes: notes?.slice(0, 4000),
            },
            { tx, createdById: existing.createdById ?? undefined },
          )
          await recalculateBankSnapshots(tx, bankId)

          await createSecondaryBillFromImport(
            item,
            party.agencyId,
            party.districtId ?? null,
            mainSiteName,
            existing.createdById ?? null,
            tx,
          )

          await importJobRepository.createRows(
            [{ jobId, excelRow: item.excelRow, status: 'success', raw: item.raw, createdEntryId: created.id }],
            tx,
          )
          return { bankEntryId: created.id }
        })

        successCount += 1
        processedRows += 1
        logSuccess.push({
          excelRow: item.excelRow,
          srNo: item.srNo,
          date: item.date,
          party: item.title,
          amount: item.amount,
          operation: 'expense',
          bankType: item.bankType,
          entryId: bankEntryId,
        })
      } catch (err) {
        failedCount += 1
        processedRows += 1
        const message = userFacingErrorMessage(err, 'This secondary-site bill row could not be imported. Please review the data and try again.')
        logFailed.push({ excelRow: item.excelRow, srNo: item.srNo, status: 'failed', reason: message })
        await importJobRepository.createRows([{ jobId, excelRow: item.excelRow, status: 'failed', reason: message, raw: item.raw }])
      }
    }

    // --- Process TRF → transfer ---
    // Group TRF rows by bankId, sort by date then excelRow
    const trfByBank = new Map<string, ValidatedTrfRow[]>()
    for (const item of trfRows) {
      const bankId = item.bankId!
      if (!bankId) {
        failedCount += 1
        processedRows += 1
        const msg = `Bank Type "${item.bankType}" not resolved`
        logFailed.push({ excelRow: item.excelRow, srNo: item.srNo, status: 'failed', reason: msg })
        await importJobRepository.createRows([{ jobId, excelRow: item.excelRow, status: 'failed', reason: msg, raw: item.raw }])
        continue
      }
      const list = trfByBank.get(bankId) ?? []
      list.push(item)
      trfByBank.set(bankId, list)
    }

    let needsCashSnapshotRecalc = false

    for (const [bankId, bankTrfRows] of trfByBank) {
      bankTrfRows.sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1
        return a.excelRow - b.excelRow
      })

      let runningBalance = 0
      await prisma.$transaction(async (tx) => {
        await lockBankRow(tx, bankId)
        runningBalance = await getCurrentBankBalance(tx, bankId)
      })

      for (const item of bankTrfRows) {
        if (await isCancelled(jobId)) {
          await rollbackJobEntries(jobId, rollbackExcelRows)
          await importJobRepository.update(jobId, { status: 'cancelled', completedAt: new Date(), lastError: 'Cancelled by user' })
          return
        }
        try {
          let bankEntryId!: string
          await prisma.$transaction(async (tx) => {
            await lockBankRow(tx, bankId)
            await lockCashSettings(tx)
            const result = await createTrfTransferFromImport(item, bankId, existing.createdById ?? null, tx, runningBalance)
            bankEntryId = result.bankEntryId
            runningBalance = result.newBankBalance
            await importJobRepository.createRows(
              [{ jobId, excelRow: item.excelRow, status: 'success', raw: item.raw, createdEntryId: bankEntryId }],
              tx,
            )
          })
          successCount += 1
          processedRows += 1
          needsCashSnapshotRecalc = true
          logSuccess.push({
            excelRow: item.excelRow,
            srNo: item.srNo,
            date: item.date,
            party: item.title,
            amount: item.amount,
            operation: item.operation,
            bankType: item.bankType,
            bankId,
            entryId: bankEntryId,
          })
        } catch (err) {
          failedCount += 1
          processedRows += 1
          const message = userFacingErrorMessage(err, 'This transfer row could not be imported. Please review Bank Type and amounts, then try again.')
          logFailed.push({ excelRow: item.excelRow, srNo: item.srNo, status: 'failed', reason: message })
          await importJobRepository.createRows([{ jobId, excelRow: item.excelRow, status: 'failed', reason: message, raw: item.raw }])
        }
      }

      await prisma.$transaction(async (tx) => {
        await lockBankRow(tx, bankId)
        await recalculateBankSnapshots(tx, bankId)
      })
    }

    if (needsCashSnapshotRecalc) {
      await prisma.$transaction(async (tx) => {
        await lockCashSettings(tx)
        await recalculateCashSnapshots(tx)
      })
    }

    // --- Process normal bank rows ---
    // DB dup check for bank rows
    const toCreate: ValidatedBankRow[] = []
    for (const item of bankRows) {
      const bankId = item.bankId!
      if (!bankId) {
        // bankId missing means bank unresolved — should not happen (paused above), but guard
        failedCount += 1
        processedRows += 1
        const msg = `Bank Type "${item.bankType}" not resolved`
        logFailed.push({ excelRow: item.excelRow, srNo: item.srNo, status: 'failed', reason: msg })
        await importJobRepository.createRows([{ jobId, excelRow: item.excelRow, status: 'failed', reason: msg, raw: item.raw }])
        continue
      }
      const isDup = await findDbDuplicate(prisma, {
        date: item.date,
        title: item.title,
        amount: item.amount,
        bankId,
      })
      if (isDup) {
        skippedCount += 1
        processedRows += 1
        logFailed.push({ excelRow: item.excelRow, srNo: item.srNo, status: 'skipped', reason: 'Duplicate already exists in database' })
        await importJobRepository.createRows([{ jobId, excelRow: item.excelRow, status: 'skipped', reason: 'Duplicate already exists in database', raw: item.raw }])
        continue
      }
      toCreate.push({ ...item, bankId })
    }

    toCreate.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1
      return a.excelRow - b.excelRow
    })

    const byBank = new Map<string, ValidatedBankRow[]>()
    for (const row of toCreate) {
      const list = byBank.get(row.bankId!) ?? []
      list.push(row)
      byBank.set(row.bankId!, list)
    }

    const batchSize = env.IMPORT_BATCH_SIZE

    for (const [bankId, bankRowBatch] of byBank) {
      let runningBalance = 0
      await prisma.$transaction(async (tx) => {
        await lockBankRow(tx, bankId)
        runningBalance = await getCurrentBankBalance(tx, bankId)
      })

      for (let i = 0; i < bankRowBatch.length; i += batchSize) {
        if (await isCancelled(jobId)) {
          await rollbackJobEntries(jobId, rollbackExcelRows)
          await importJobRepository.update(jobId, {
            status: 'cancelled',
            completedAt: new Date(),
            lastError: 'Cancelled by user',
          })
          return
        }
        const chunk = bankRowBatch.slice(i, i + batchSize)
        await prisma.$transaction(async (tx) => {
          await lockBankRow(tx, bankId)
          for (const item of chunk) {
            try {
              const entryType = item.operation === 'income' ? 'credit' : 'debit'
              if (entryType === 'debit') {
                const bank = await tx.bank.findFirst({ where: { id: bankId, deletedAt: null } })
                const ccLimit = bank?.ccLimit != null ? bank.ccLimit.toNumber() : 0
                if (item.amount > round2(runningBalance + ccLimit) + 0.0001) {
                  throw new Error(`Insufficient bank balance (available ${round2(runningBalance + ccLimit)})`)
                }
              }

              // Resolve vendor/agency links when Party matched vendor or agency master
              let agencyId: string | undefined
              let districtId: string | undefined
              let vendorId: string | undefined
              if (item.vendorId || item.agencyId || item.title?.trim()) {
                try {
                  const party = await resolveImportPartyLinks({
                    vendorId: item.vendorId,
                    agencyId: item.agencyId,
                    partyName: item.title,
                  })
                  vendorId = party.vendorId
                  agencyId = party.agencyId
                  districtId = party.districtId ?? undefined
                } catch {
                  // non-fatal — entry still created, just without party master links
                }
              }

              const created = await bankEntryService.createImported(
                {
                  operation: item.operation,
                  date: item.date,
                  title: item.title,
                  amount: item.amount,
                  bankId,
                  vendorId,
                  agencyId,
                  districtId,
                  siteId: item.siteId,
                  refSiteId: item.refSiteId,
                  categoryId: item.categoryId,
                  subCategoryIds: item.subCategoryIds,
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
                bankType: item.bankType,
                bankId,
                entryId: created.id,
              })
              await importJobRepository.createRows(
                [{ jobId, excelRow: item.excelRow, status: 'success', raw: item.raw, createdEntryId: created.id }],
                tx,
              )
            } catch (err) {
              failedCount += 1
              processedRows += 1
              const message = userFacingErrorMessage(err, 'This row could not be imported. Please review the data and try again.')
              logFailed.push({ excelRow: item.excelRow, srNo: item.srNo, status: 'failed', reason: message })
              await importJobRepository.createRows(
                [{ jobId, excelRow: item.excelRow, status: 'failed', reason: message, raw: item.raw }],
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
      mapping: withoutRetryExcelRows(buildJobMapping(headers)) as unknown as Prisma.InputJsonValue,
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
    const message = userFacingErrorMessage(err, 'The import could not be completed. Please try again or contact support.')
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
