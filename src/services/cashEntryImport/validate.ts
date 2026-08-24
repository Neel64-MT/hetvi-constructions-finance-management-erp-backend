import {
  isEmptyAmountCell,
  normalizeCapexOpex,
  parsePositiveAmount,
  parseSheet1Date,
} from '../common/import/excelCells.js'
import { splitDetailsSubAliases } from '../bankEntryImport/categoryResolve.js'
import { checkSrNoDuplicates } from '../bankEntryImport/validate.js'
import { mapRawToCashSheet1 } from './mapping.js'
import {
  resolveCashEntryEmployeeId,
  resolveCashEntrySites,
  resolveVendorId,
  type CashMasterLookupMaps,
} from './masterResolve.js'
import type { CashSheet1MappedRow, ImportRawRow, ValidatedCashImportRow } from './types.js'

export { checkSrNoDuplicates }

export type CashRowOutcome =
  | { kind: 'skip'; excelRow: number; reason: string; raw: Record<string, string>; mapped: CashSheet1MappedRow }
  | {
      kind: 'fail'
      excelRow: number
      reason: string
      field?: string
      raw: Record<string, string>
      mapped: CashSheet1MappedRow
    }
  | { kind: 'ok'; value: ValidatedCashImportRow; mapped: CashSheet1MappedRow }

function norm(s: string): string {
  return s.trim().toLowerCase()
}

export function classifyCashSheet1Row(
  raw: ImportRawRow,
  masters: CashMasterLookupMaps,
  fileDupKeys: Set<string>,
): CashRowOutcome {
  const mapped = mapRawToCashSheet1(raw)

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

  const hasIncome = !isEmptyAmountCell(mapped.incomeRaw)
  const hasExpense = !isEmptyAmountCell(mapped.expenseRaw)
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

  const dupKey = `${date}|${norm(mapped.partyName)}|${amount}`
  if (fileDupKeys.has(dupKey)) {
    return {
      kind: 'skip',
      excelRow: raw.excelRow,
      reason: 'Duplicate in file (Date+Party+Amount)',
      raw: raw.cells,
      mapped,
    }
  }
  fileDupKeys.add(dupKey)

  let categoryId: string | undefined
  let subCategoryIds: string[] | undefined
  if (mapped.particular) {
    const cat = masters.categoriesByName.get(norm(mapped.particular))
    if (cat) {
      categoryId = cat.id
      if (mapped.detailsT) {
        const ids: string[] = []
        for (const detailAlias of splitDetailsSubAliases(mapped.detailsT)) {
          const sub = masters.subCategoriesByKey.get(`${cat.id}::${norm(detailAlias)}`)
          if (sub && !ids.includes(sub.id)) ids.push(sub.id)
        }
        if (ids.length) subCategoryIds = ids
      }
    }
  }

  const { siteId, refSiteId } = resolveCashEntrySites(masters, mapped.siteName)
  const vendorId = resolveVendorId(masters, mapped.contractor)
  const paymentByEmployeeId = resolveCashEntryEmployeeId(masters, mapped.paymentor, mapped.ref)

  const notes = mapped.detailsT ? `Subtitle: ${mapped.detailsT}` : undefined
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
      categoryId,
      subCategoryIds,
      siteId,
      refSiteId,
      vendorId,
      paymentByEmployeeId,
      notes: notes?.slice(0, 4000),
      capexOpex,
      raw: raw.cells,
    },
  }
}

export async function findCashDbDuplicate(
  prismaLike: {
    cashEntry: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      findFirst: (args: any) => Promise<{ id: string } | null>
    }
  },
  opts: { date: string; title: string; amount: number },
): Promise<boolean> {
  const row = await prismaLike.cashEntry.findFirst({
    where: {
      deletedAt: null,
      date: new Date(`${opts.date}T00:00:00.000Z`),
      title: { equals: opts.title, mode: 'insensitive' },
      amount: opts.amount,
      source: 'import',
    },
    select: { id: true },
  })
  return row != null
}
