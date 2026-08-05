import {
  isCashWithdrawalRow,
  normalizeCapexOpex,
  parsePositiveAmount,
  parseSheet1Date,
} from './sheet1Helpers.js'
import { mapRawToSheet1 } from './mapping.js'
import { DEFAULT_CASH_SKIP_KEYWORDS } from './types.js'
import type { ImportRawRow, Sheet1MappedRow, ValidatedImportRow } from './types.js'

export type RowOutcome =
  | { kind: 'skip'; excelRow: number; reason: string; raw: Record<string, string>; mapped: Sheet1MappedRow }
  | { kind: 'fail'; excelRow: number; reason: string; field?: string; raw: Record<string, string>; mapped: Sheet1MappedRow }
  | { kind: 'ok'; value: Omit<ValidatedImportRow, 'bankId'> & { bankId?: string }; mapped: Sheet1MappedRow }

export type MasterLookupMaps = {
  categoriesByName: Map<string, { id: string; name: string }>
  subCategoriesByKey: Map<string, { id: string; categoryId: string; name: string }>
  banksByName: Map<string, { id: string; name: string; status: string }>
  aliasesByName: Map<string, string> // alias lower -> bankId
}

function norm(s: string): string {
  return s.trim().toLowerCase()
}

export function checkSrNoDuplicates(mappedRows: Sheet1MappedRow[]): string | null {
  const seen = new Map<string, number>()
  for (const row of mappedRows) {
    const key = norm(row.srNo)
    if (!key) continue
    if (seen.has(key)) {
      return `Duplicate Sr.No "${row.srNo}" at rows ${seen.get(key)} and ${row.excelRow}`
    }
    seen.set(key, row.excelRow)
  }
  return null
}

export function shouldSkipCashSheet1(mapped: Sheet1MappedRow): string | null {
  if (isCashWithdrawalRow(mapped.partyName, mapped.particular, mapped.detailsT)) {
    return 'CASH_SKIPPED: Cash W/d (pending)'
  }
  const blob = Object.values(mapped.cells).join(' ').toLowerCase()
  for (const kw of DEFAULT_CASH_SKIP_KEYWORDS) {
    if (blob.includes(kw)) return `CASH_SKIPPED: matched "${kw}"`
  }
  return null
}

export function classifySheet1Row(
  raw: ImportRawRow,
  masters: MasterLookupMaps,
  fileDupKeys: Set<string>,
): RowOutcome {
  const mapped = mapRawToSheet1(raw)

  const cash = shouldSkipCashSheet1(mapped)
  if (cash) {
    return { kind: 'skip', excelRow: raw.excelRow, reason: cash, raw: raw.cells, mapped }
  }

  const date = parseSheet1Date(mapped.dateRaw)
  if (!date) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Invalid Date',
      field: 'date',
      raw: raw.cells,
      mapped,
    }
  }
  mapped.date = date

  if (!mapped.partyName) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Party Name is required',
      field: 'partyName',
      raw: raw.cells,
      mapped,
    }
  }

  if (!mapped.bankType) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Bank Type is required',
      field: 'bankType',
      raw: raw.cells,
      mapped,
    }
  }

  const hasIncome = mapped.incomeRaw.trim().length > 0
  const hasExpense = mapped.expenseRaw.trim().length > 0
  if (hasIncome && hasExpense) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Both Income and Expense are filled',
      field: 'amount',
      raw: raw.cells,
      mapped,
    }
  }
  if (!hasIncome && !hasExpense) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Income or Expense amount is required',
      field: 'amount',
      raw: raw.cells,
      mapped,
    }
  }

  let operation: 'income' | 'expense'
  let amount: number | null
  if (hasIncome) {
    operation = 'income'
    amount = parsePositiveAmount(mapped.incomeRaw)
  } else {
    operation = 'expense'
    amount = parsePositiveAmount(mapped.expenseRaw)
  }
  if (amount == null) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Invalid Amount — must be greater than zero',
      field: 'amount',
      raw: raw.cells,
      mapped,
    }
  }

  const bankKey = norm(mapped.bankType)
  let bankId = masters.aliasesByName.get(bankKey)
  if (!bankId) {
    const bank = masters.banksByName.get(bankKey)
    if (bank && bank.status === 'active') bankId = bank.id
  }

  const dupKey = `${date}|${norm(mapped.partyName)}|${amount}|${bankKey}`
  if (fileDupKeys.has(dupKey)) {
    return {
      kind: 'skip',
      excelRow: raw.excelRow,
      reason: 'Duplicate in file (Date+Party+Amount+Bank Type)',
      raw: raw.cells,
      mapped,
    }
  }
  fileDupKeys.add(dupKey)

  let categoryId: string | undefined
  let subCategoryId: string | undefined
  if (mapped.particular) {
    const cat = masters.categoriesByName.get(norm(mapped.particular))
    if (cat) {
      categoryId = cat.id
      if (mapped.detailsT) {
        const sub = masters.subCategoriesByKey.get(`${cat.id}::${norm(mapped.detailsT)}`)
        if (sub) subCategoryId = sub.id
      }
    }
  }

  const notes = mapped.detailsT ? `Subtitle: ${mapped.detailsT}` : undefined
  const reference = mapped.ref || undefined
  const capexOpex = normalizeCapexOpex(mapped.capOp)

  return {
    kind: 'ok',
    mapped,
    value: {
      excelRow: raw.excelRow,
      srNo: mapped.srNo,
      date,
      title: mapped.partyName.slice(0, 512),
      operation,
      amount,
      bankType: mapped.bankType,
      bankId,
      categoryId,
      subCategoryId,
      reference: reference?.slice(0, 128),
      notes: notes?.slice(0, 4000),
      capexOpex,
      raw: raw.cells,
    },
  }
}

export async function findDbDuplicate(
  prismaLike: {
    bankEntry: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      findFirst: (args: any) => Promise<{ id: string } | null>
    }
  },
  opts: { date: string; title: string; amount: number; bankId: string },
): Promise<boolean> {
  const row = await prismaLike.bankEntry.findFirst({
    where: {
      deletedAt: null,
      bankId: opts.bankId,
      date: new Date(`${opts.date}T00:00:00.000Z`),
      title: { equals: opts.title, mode: 'insensitive' },
      amount: opts.amount,
      source: 'import',
    },
    select: { id: true },
  })
  return row != null
}
