import {
  isEmptyAmountCell,
  normalizeCapexOpex,
  parsePositiveAmount,
  parseSheet1Date,
} from '../common/import/excelCells.js'
import { resolveImportPartyKey } from '../common/import/importEntityKey.js'
import { splitDetailsSubAliases } from '../bankEntryImport/categoryResolve.js'
import {
  bumpInvestorUnresolved,
  resolveInvestorId,
  type InvestorAliasMap,
} from '../bankEntryImport/investorResolve.js'
import {
  BANK_IMPORT_TYPE_INVESTMENT,
  BANK_IMPORT_TYPE_INVESTOR,
  BANK_IMPORT_TYPE_LOAN,
  BANK_IMPORT_TYPE_UPAD,
  type ValidatedInvestmentImportRow,
  type ValidatedLoanRow,
} from '../bankEntryImport/types.js'
import { checkSrNoDuplicates } from '../bankEntryImport/validate.js'
import { mapRawToCashSheet1 } from './mapping.js'
import {
  resolveCashEntryEmployeeId,
  resolveCashEntrySites,
  resolveVendorId,
  type CashMasterLookupMaps,
} from './masterResolve.js'
import type {
  CashSheet1MappedRow,
  ImportRawRow,
  UnresolvedMasterAlias,
  ValidatedCashImportItem,
  ValidatedCashImportRow,
} from './types.js'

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
  | { kind: 'ok'; value: ValidatedCashImportItem; mapped: CashSheet1MappedRow }

function norm(s: string): string {
  return s.trim().toLowerCase()
}

function isInvestmentType(rowType: string): boolean {
  const t = norm(rowType)
  return t === BANK_IMPORT_TYPE_INVESTMENT || t === BANK_IMPORT_TYPE_INVESTOR
}

function isUpadType(rowType: string): boolean {
  const t = norm(rowType)
  return t === BANK_IMPORT_TYPE_UPAD || t === 'upda'
}

function isLoanType(rowType: string): boolean {
  return norm(rowType) === BANK_IMPORT_TYPE_LOAN
}

function resolveCashLoanParty(
  masters: CashMasterLookupMaps,
  partyName: string,
  contractor: string,
  entityKey: string,
): { agencyId?: string; vendorId?: string } {
  const keys = [partyName.trim(), contractor.trim(), entityKey.trim()].filter(Boolean)
  for (const k of keys) {
    const agency = masters.agenciesByName.get(norm(k))
    if (agency) return { agencyId: agency.id }
  }
  for (const k of keys) {
    const vendorId = resolveVendorId(masters, k)
    if (vendorId) return { vendorId }
  }
  return {}
}

export function classifyCashSheet1Row(
  raw: ImportRawRow,
  masters: CashMasterLookupMaps,
  fileDupKeys: Set<string>,
  unresolvedInvestorMap: Map<string, UnresolvedMasterAlias> = new Map(),
  investorAliases: InvestorAliasMap = {},
  unresolvedVendorMap: Map<string, UnresolvedMasterAlias> = new Map(),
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

  // ---- Investment / Investor / UPAD ----
  if (isInvestmentType(mapped.rowType) || isUpadType(mapped.rowType)) {
    const isUpad = isUpadType(mapped.rowType)
    if (isUpad && operation !== 'expense') {
      return {
        kind: 'fail',
        excelRow: raw.excelRow,
        reason: 'UPAD row must have an Expense amount',
        field: 'amount',
        raw: raw.cells,
        mapped,
      }
    }

    const entityKey = resolveImportPartyKey({
      siteName: mapped.siteName,
      contractor: mapped.contractor,
      partyName: mapped.partyName,
    })
    if (!entityKey) {
      return {
        kind: 'fail',
        excelRow: raw.excelRow,
        reason: 'Site Name, Contractor, or Party Name is required for Investment/Investor',
        field: 'siteName',
        raw: raw.cells,
        mapped,
      }
    }

    const invDup = `investment|${date}|${norm(entityKey)}|${amount}|${operation}|${isUpad ? 'upad' : 'investment'}`
    if (fileDupKeys.has(invDup)) {
      return {
        kind: 'skip',
        excelRow: raw.excelRow,
        reason: 'Duplicate Investment/UPAD in file',
        raw: raw.cells,
        mapped,
      }
    }
    fileDupKeys.add(invDup)

    const investorId = resolveInvestorId(
      entityKey,
      masters.investorsByName ?? new Map(),
      investorAliases,
    )
    if (!investorId) {
      bumpInvestorUnresolved(unresolvedInvestorMap, entityKey, raw.excelRow)
    }

    const notes = mapped.detailsT ? `Subtitle: ${mapped.detailsT}` : undefined
    const value: ValidatedInvestmentImportRow = {
      kind: 'investment',
      excelRow: raw.excelRow,
      srNo: mapped.srNo,
      date,
      title: mapped.partyName.slice(0, 512),
      operation,
      amount,
      investorId,
      partyAlias: entityKey,
      isUpad,
      fundingMode: 'cash',
      reference: mapped.ref || undefined,
      notes: notes?.slice(0, 4000),
      raw: raw.cells,
    }
    return { kind: 'ok', value, mapped }
  }

  // ---- Loan ----
  if (isLoanType(mapped.rowType)) {
    const entityKey = resolveImportPartyKey({
      siteName: mapped.siteName,
      contractor: mapped.contractor,
      partyName: mapped.partyName,
    })
    const loanTitle = (mapped.partyName.trim() || entityKey).slice(0, 512)
    if (!loanTitle) {
      return {
        kind: 'fail',
        excelRow: raw.excelRow,
        reason: 'Site Name, Contractor, or Party Name is required for Loan',
        field: 'siteName',
        raw: raw.cells,
        mapped,
      }
    }

    const dupKey = `loan|${date}|${norm(loanTitle)}|${amount}|${operation}`
    if (fileDupKeys.has(dupKey)) {
      return {
        kind: 'skip',
        excelRow: raw.excelRow,
        reason: 'Duplicate Loan in file',
        raw: raw.cells,
        mapped,
      }
    }
    fileDupKeys.add(dupKey)

    const party = resolveCashLoanParty(
      masters,
      mapped.partyName,
      mapped.contractor,
      loanTitle,
    )
    if (!party.agencyId && !party.vendorId) {
      const alias = mapped.partyName.trim() || mapped.contractor.trim() || loanTitle
      if (alias) {
        const key = norm(alias)
        const cur = unresolvedVendorMap.get(key) ?? { alias, rowCount: 0, sampleRows: [] }
        cur.rowCount += 1
        if (cur.sampleRows.length < 5) cur.sampleRows.push(raw.excelRow)
        unresolvedVendorMap.set(key, cur)
      }
    }

    const notes = mapped.detailsT ? `Subtitle: ${mapped.detailsT}` : undefined
    const value: ValidatedLoanRow = {
      kind: 'loan',
      excelRow: raw.excelRow,
      srNo: mapped.srNo,
      date,
      title: loanTitle,
      partyName: mapped.partyName.slice(0, 512),
      operation,
      amount,
      bankType: 'Cash',
      fundingMode: 'cash',
      vendorId: party.vendorId,
      agencyId: party.agencyId,
      reference: mapped.ref || undefined,
      notes: notes?.slice(0, 4000),
      raw: raw.cells,
    }
    return { kind: 'ok', value, mapped }
  }

  // ---- Normal cash ----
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

  const value: ValidatedCashImportRow = {
    kind: 'cash',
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
  }
  return { kind: 'ok', mapped, value }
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
