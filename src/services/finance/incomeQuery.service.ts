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
import type { ListIncomeQuery } from '../../validators/income.validator.js'
import { exportLedgerEntriesCsv } from './ledgerExport.js'

const operatingIncome: Prisma.BankEntryWhereInput = {
  entryClass: 'operating',
  flowType: 'income',
  deletedAt: null,
}

function buildSharedFilters(query: ListIncomeQuery): {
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
    ...(query.agencyId ? { agencyId: query.agencyId } : {}),
    ...(query.districtId ? { districtId: query.districtId } : {}),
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
      ...operatingIncome,
      ...shared,
      ...(query.bankId ? { bankId: query.bankId } : {}),
    },
    cashWhere: {
      entryClass: 'operating',
      flowType: 'income',
      deletedAt: null,
      ...shared,
    },
  }
}

export async function listOperatingIncome(query: ListIncomeQuery) {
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
    return exportLedgerEntriesCsv(merged, 'income', 'Operating Income')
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

export async function findOperatingIncomeById(id: string): Promise<LedgerEntryDto | null> {
  const bank = await bankEntryRepository.findById(id)
  if (bank && bank.entryClass === 'operating' && bank.flowType === 'income') {
    return mapBankEntry(bank)
  }
  const cash = await cashEntryRepository.findById(id)
  if (cash && cash.entryClass === 'operating' && cash.flowType === 'income') {
    return mapCashEntry(cash)
  }
  return null
}

export async function resolveRegisterTypeForIncome(id: string): Promise<'bank' | 'cash' | null> {
  const bank = await bankEntryRepository.findByIdRaw(id)
  if (bank && bank.entryClass === 'operating' && bank.flowType === 'income') return 'bank'
  const cash = await cashEntryRepository.findByIdRaw(id)
  if (cash && cash.entryClass === 'operating' && cash.flowType === 'income') return 'cash'
  return null
}
