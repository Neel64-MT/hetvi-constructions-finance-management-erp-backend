import type { Prisma } from '@prisma/client'
import { prisma } from '../../database/prisma.client.js'
import { bankEntryInclude, bankEntryRepository } from '../../repositories/bankEntry.repository.js'
import { cashEntryInclude, cashEntryRepository } from '../../repositories/cashEntry.repository.js'
import { parseDateOnly } from '../../shared/finance/money.js'
import {
  mapBankEntry,
  mapCashEntry,
  mergeSortLedgerEntries,
  type LedgerEntryDto,
} from '../../shared/finance/ledgerDto.js'
import { paginatedResult } from '../../shared/utils/index.js'
import type { ListExpenseQuery } from '../../validators/expense.validator.js'
import { exportLedgerEntriesCsv } from './ledgerExport.js'

function buildSharedFilters(query: ListExpenseQuery): {
  bankWhere: Prisma.BankEntryWhereInput
  cashWhere: Prisma.CashEntryWhereInput
} {
  const search = query.search?.trim()
  const dateFilter =
    query.fromDate || query.toDate
      ? {
          date: {
            ...(query.fromDate ? { gte: parseDateOnly(query.fromDate) } : {}),
            ...(query.toDate ? { lte: parseDateOnly(query.toDate) } : {}),
          },
        }
      : {}
  const shared = {
    ...dateFilter,
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.subCategoryId
      ? { entrySubCategories: { some: { subCategoryId: query.subCategoryId } } }
      : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: 'insensitive' as const } },
            { reference: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  }
  return {
    bankWhere: {
      entryClass: 'operating',
      flowType: 'expense',
      deletedAt: null,
      ...shared,
      ...(query.bankId ? { bankId: query.bankId } : {}),
    },
    cashWhere: {
      entryClass: 'operating',
      flowType: 'expense',
      deletedAt: null,
      ...shared,
    },
  }
}

export async function listOperatingExpense(query: ListExpenseQuery) {
  const { bankWhere, cashWhere } = buildSharedFilters(query)
  const includeBank = !query.paymentSource || query.paymentSource === 'bank'
  const includeCash = !query.paymentSource || query.paymentSource === 'cash'

  if (query.export === 'csv') {
    const [bankRows, cashRows] = await Promise.all([
      includeBank
        ? prisma.bankEntry.findMany({
            where: bankWhere,
            take: 10_000,
            orderBy: [{ date: query.sortOrder }, { createdAt: query.sortOrder }],
            include: bankEntryInclude,
          })
        : Promise.resolve([]),
      includeCash
        ? prisma.cashEntry.findMany({
            where: cashWhere,
            take: 10_000,
            orderBy: [{ date: query.sortOrder }, { createdAt: query.sortOrder }],
            include: cashEntryInclude,
          })
        : Promise.resolve([]),
    ])
    const merged = mergeSortLedgerEntries(
      [...bankRows.map(mapBankEntry), ...cashRows.map(mapCashEntry)],
      query.sortOrder,
    )
    return exportLedgerEntriesCsv(merged, 'expense', 'Operating Expense')
  }

  const [bankCount, cashCount] = await Promise.all([
    includeBank ? bankEntryRepository.count(bankWhere) : Promise.resolve(0),
    includeCash ? cashEntryRepository.count(cashWhere) : Promise.resolve(0),
  ])
  const total = bankCount + cashCount
  const fetchLimit = query.page * query.limit

  const [bankRows, cashRows] = await Promise.all([
    includeBank
      ? prisma.bankEntry.findMany({
          where: bankWhere,
          take: fetchLimit,
          orderBy: [{ date: query.sortOrder }, { createdAt: query.sortOrder }],
          include: bankEntryInclude,
        })
      : Promise.resolve([]),
    includeCash
      ? prisma.cashEntry.findMany({
          where: cashWhere,
          take: fetchLimit,
          orderBy: [{ date: query.sortOrder }, { createdAt: query.sortOrder }],
          include: cashEntryInclude,
        })
      : Promise.resolve([]),
  ])

  const merged = mergeSortLedgerEntries(
    [...bankRows.map(mapBankEntry), ...cashRows.map(mapCashEntry)],
    query.sortOrder,
  )
  const skip = (query.page - 1) * query.limit
  const items = merged.slice(skip, skip + query.limit)
  return paginatedResult(items, query.page, query.limit, total)
}

export async function findOperatingExpenseById(id: string): Promise<LedgerEntryDto | null> {
  const bank = await bankEntryRepository.findById(id)
  if (bank && bank.entryClass === 'operating' && bank.flowType === 'expense') {
    return mapBankEntry(bank)
  }
  const cash = await cashEntryRepository.findById(id)
  if (cash && cash.entryClass === 'operating' && cash.flowType === 'expense') {
    return mapCashEntry(cash)
  }
  return null
}

export async function resolveRegisterTypeForExpense(id: string): Promise<'bank' | 'cash' | null> {
  const bank = await bankEntryRepository.findByIdRaw(id)
  if (bank && bank.entryClass === 'operating' && bank.flowType === 'expense') return 'bank'
  const cash = await cashEntryRepository.findByIdRaw(id)
  if (cash && cash.entryClass === 'operating' && cash.flowType === 'expense') return 'cash'
  return null
}

function isRefundCandidate(row: {
  entryClass: string
  flowType: string | null
  entryType: string
  source: string
  refundOfEntryId: string | null
}): boolean {
  if (row.entryClass !== 'operating' || row.refundOfEntryId != null) return false
  if (row.source !== 'bill' && row.source !== 'manual' && row.source !== 'import') return false
  return (
    (row.entryType === 'debit' && row.flowType === 'expense') ||
    (row.entryType === 'credit' && row.flowType === 'income')
  )
}

export async function findRefundableEntryById(id: string): Promise<LedgerEntryDto | null> {
  const bank = await bankEntryRepository.findById(id)
  if (bank && isRefundCandidate(bank)) return mapBankEntry(bank)
  const cash = await cashEntryRepository.findById(id)
  if (cash && isRefundCandidate(cash)) return mapCashEntry(cash)
  return null
}

export async function resolveRegisterTypeForRefundable(
  id: string,
): Promise<'bank' | 'cash' | null> {
  const bank = await bankEntryRepository.findByIdRaw(id)
  if (bank && isRefundCandidate(bank)) return 'bank'
  const cash = await cashEntryRepository.findByIdRaw(id)
  if (cash && isRefundCandidate(cash)) return 'cash'
  return null
}
