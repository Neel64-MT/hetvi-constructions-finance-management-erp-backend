import {
  isCashWithdrawalRow,
  normalizeCapexOpex,
  isEmptyAmountCell,
  normalizePlaceholderCell,
  parsePositiveAmount,
  parseSheet1Date,
} from './sheet1Helpers.js'
import { mapRawToSheet1 } from './mapping.js'
import {
  BANK_IMPORT_TYPE_INVESTMENT,
  BANK_IMPORT_TYPE_INVESTOR,
  BANK_IMPORT_TYPE_LOAN,
  BANK_IMPORT_TYPE_SECONDARY,
  BANK_IMPORT_TYPE_SITE,
  BANK_IMPORT_TYPE_TRF,
  BANK_IMPORT_TYPE_UPAD,
  DEFAULT_CASH_SKIP_KEYWORDS,
} from './types.js'
import type {
  ImportRawRow,
  Sheet1MappedRow,
  UnresolvedBankAlias,
  UnresolvedVendorAlias,
  UnresolvedSecondarySiteAlias,
  UnresolvedCategoryAlias,
  UnresolvedSubCategoryAlias,
  UnresolvedInvestorAlias,
  CategoryAliasMap,
  SubCategoryAliasMap,
  ValidatedBankRow,
  ValidatedInvestmentImportRow,
  ValidatedLoanRow,
  ValidatedSecondaryRow,
  ValidatedTrfRow,
  ValidatedImportRow,
} from './types.js'
import type { VendorLookupMaps } from '../billImport/agencyResolve.js'
import { isPartyMasterResolved, resolveLoanPartyResolution, resolvePartyResolution } from '../billImport/agencyResolve.js'
import {
  matchActiveLoanForRepayment,
  type ActiveLoanLookup,
} from './loanImport.js'
import {
  bumpCategoryUnresolved,
  bumpSubCategoryUnresolved,
  resolveExpenseCategoryIds,
  splitDetailsSubAliases,
} from './categoryResolve.js'
import {
  bumpInvestorUnresolved,
  resolveInvestorId,
  type InvestorAliasMap,
} from './investorResolve.js'
import { resolveImportPartyKey } from '../common/import/importEntityKey.js'

export type RowOutcome =
  | { kind: 'ignore'; excelRow: number }
  | { kind: 'skip'; excelRow: number; reason: string; raw: Record<string, string>; mapped: Sheet1MappedRow }
  | { kind: 'fail'; excelRow: number; reason: string; field?: string; raw: Record<string, string>; mapped: Sheet1MappedRow }
  | { kind: 'ok'; value: ValidatedImportRow; mapped: Sheet1MappedRow }

export type MasterLookupMaps = {
  categoriesByName: Map<string, { id: string; name: string }>
  subCategoriesByKey: Map<string, { id: string; categoryId: string; name: string }>
  banksByName: Map<string, { id: string; name: string; status: string }>
  aliasesByName: Map<string, string> // alias lower -> bankId
  vendorMaps: VendorLookupMaps
  /** Main sites by lowercased name (parentSiteId null) */
  sitesByName: Map<string, { id: string; name: string }>
  /** Unique secondary-site name → parent main site */
  secondarySitesByName: Map<string, { id: string; siteId: string; mainSiteName: string }>
  secondarySitesById: Map<string, { id: string; siteId: string; mainSiteName: string }>
  /** Active loans for Party Name auto-link to repayments */
  activeLoans: ActiveLoanLookup[]
  investorsByName: Map<string, { id: string; name: string }>
}

function norm(s: string): string {
  return s.trim().toLowerCase()
}

/** Opening balance or summary rows have no date and a special party like "Opening". */
function isOpeningRow(mapped: Sheet1MappedRow): boolean {
  const p = norm(mapped.partyName)
  const d = mapped.dateRaw.trim()
  if (!d && (p === 'opening' || p === 'balance' || p === 'ob')) return true
  // Row 4 in real file: party="Opening", no date, no type
  if (p === 'opening') return true
  return false
}

export function checkSrNoDuplicates(mappedRows: Array<{ srNo: string; excelRow: number }>): string | null {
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

function resolveBank(
  bankType: string,
  masters: MasterLookupMaps,
): string | undefined {
  const key = norm(bankType)
  let bankId = masters.aliasesByName.get(key)
  if (!bankId) {
    const bank = masters.banksByName.get(key)
    if (bank && bank.status === 'active') bankId = bank.id
  }
  return bankId
}

function bumpBankUnresolved(
  map: Map<string, UnresolvedBankAlias>,
  alias: string,
  excelRow: number,
): void {
  const key = norm(alias)
  const cur = map.get(key) ?? { alias: alias.trim(), rowCount: 0, sampleRows: [] }
  cur.rowCount += 1
  if (cur.sampleRows.length < 5) cur.sampleRows.push(excelRow)
  map.set(key, cur)
}

function bumpVendorUnresolved(
  map: Map<string, UnresolvedVendorAlias>,
  alias: string,
  excelRow: number,
): void {
  const key = norm(alias)
  if (!key) return
  const cur = map.get(key) ?? { alias: alias.trim(), rowCount: 0, sampleRows: [] }
  cur.rowCount += 1
  if (cur.sampleRows.length < 5) cur.sampleRows.push(excelRow)
  map.set(key, cur)
}

function bumpSecondaryUnresolved(
  map: Map<string, UnresolvedSecondarySiteAlias>,
  alias: string,
  excelRow: number,
): void {
  const key = norm(alias)
  if (!key) return
  const cur = map.get(key) ?? { alias: alias.trim(), rowCount: 0, sampleRows: [] }
  cur.rowCount += 1
  if (cur.sampleRows.length < 5) cur.sampleRows.push(excelRow)
  map.set(key, cur)
}

export function isInvestmentCapitalExcelRow(mapped: Sheet1MappedRow): boolean {
  const t = norm(mapped.rowType)
  return t === BANK_IMPORT_TYPE_INVESTMENT || t === BANK_IMPORT_TYPE_INVESTOR
}

export function isUpadExcelRow(mapped: Sheet1MappedRow): boolean {
  const t = norm(mapped.rowType)
  return t === BANK_IMPORT_TYPE_UPAD || t === 'upda'
}

/**
 * Classify one raw row from the Bank Payment Register.
 * Returns skip / fail / ok where ok carries a typed ValidatedImportRow.
 *
 * The caller collects unresolved bank / vendor aliases into the provided Maps
 * and later decides whether to pause the job for mapping.
 */
export function classifySheet1Row(
  raw: ImportRawRow,
  masters: MasterLookupMaps,
  fileDupKeys: Set<string>,
  unresolvedBankMap: Map<string, UnresolvedBankAlias> = new Map(),
  unresolvedVendorMap: Map<string, UnresolvedVendorAlias> = new Map(),
  unresolvedSecondaryMap: Map<string, UnresolvedSecondarySiteAlias> = new Map(),
  unresolvedCategoryMap: Map<string, UnresolvedCategoryAlias> = new Map(),
  unresolvedSubCategoryMap: Map<string, UnresolvedSubCategoryAlias> = new Map(),
  categoryAliases: CategoryAliasMap = {},
  subCategoryAliases: SubCategoryAliasMap = {},
  unresolvedInvestorMap: Map<string, UnresolvedInvestorAlias> = new Map(),
  investorAliases: InvestorAliasMap = {},
): RowOutcome {
  const mapped = mapRawToSheet1(raw)

  // Opening / summary rows are ignored (not counted or written to the import log)
  if (isOpeningRow(mapped)) {
    return { kind: 'ignore', excelRow: raw.excelRow }
  }

  // Skip cash-withdrawal-like rows (except TRF / Investment / UPAD)
  const rowTypeLower = norm(mapped.rowType)
  if (
    rowTypeLower !== BANK_IMPORT_TYPE_TRF &&
    !isInvestmentCapitalExcelRow(mapped) &&
    !isUpadExcelRow(mapped)
  ) {
    const cash = shouldSkipCashSheet1(mapped)
    if (cash) {
      return { kind: 'skip', excelRow: raw.excelRow, reason: cash, raw: raw.cells, mapped }
    }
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

  // --- Bank Type required (all rows except Investment/UPAD which post to Cash only) ---
  if (
    !mapped.bankType &&
    !isInvestmentCapitalExcelRow(mapped) &&
    !isUpadExcelRow(mapped)
  ) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Bank Type is required',
      field: 'bankType',
      raw: raw.cells,
      mapped,
    }
  }

  // Treat blank, 0, and "-" as empty on the unused side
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

  // ---- Investment / Investor / UPAD (Investment module + Bank ledger) ----
  if (isInvestmentCapitalExcelRow(mapped) || isUpadExcelRow(mapped)) {
    const isUpad = isUpadExcelRow(mapped)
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

    const invDup = `investment|${date}|${norm(entityKey)}|${amount}|${operation}|${isUpad ? 'upad' : 'investment'}|${norm(mapped.bankType)}`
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

    const bankId = resolveBank(mapped.bankType, masters)
    if (!bankId) {
      bumpBankUnresolved(unresolvedBankMap, mapped.bankType, raw.excelRow)
    }

    const investorId = resolveInvestorId(
      entityKey,
      masters.investorsByName ?? new Map(),
      investorAliases,
    )
    if (!investorId) {
      bumpInvestorUnresolved(unresolvedInvestorMap, entityKey, raw.excelRow)
    }

    const notes = normalizePlaceholderCell(mapped.detailsT)
      ? `Subtitle: ${normalizePlaceholderCell(mapped.detailsT)}`
      : undefined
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
      fundingMode: 'bank',
      bankType: mapped.bankType,
      bankId,
      reference: mapped.ref || undefined,
      notes: notes?.slice(0, 4000),
      raw: raw.cells,
    }
    return { kind: 'ok', value, mapped }
  }

  const bankId = resolveBank(mapped.bankType, masters)
  if (!bankId) {
    bumpBankUnresolved(unresolvedBankMap, mapped.bankType, raw.excelRow)
  }

  // ---- TRF rows ----
  if (rowTypeLower === BANK_IMPORT_TYPE_TRF) {
    const dupKey = `trf|${date}|${norm(mapped.partyName)}|${amount}|${norm(mapped.bankType)}`
    if (fileDupKeys.has(dupKey)) {
      return { kind: 'skip', excelRow: raw.excelRow, reason: 'Duplicate TRF in file', raw: raw.cells, mapped }
    }
    fileDupKeys.add(dupKey)

    const value: ValidatedTrfRow = {
      kind: 'trf',
      excelRow: raw.excelRow,
      srNo: mapped.srNo,
      date,
      title: mapped.partyName.slice(0, 512),
      operation,
      amount,
      bankType: mapped.bankType,
      bankId,
      reference: mapped.ref || undefined,
      raw: raw.cells,
    }
    return { kind: 'ok', value, mapped }
  }

  // ---- Secondary rows ----
  if (rowTypeLower === BANK_IMPORT_TYPE_SECONDARY) {
    // Secondary must be an expense
    if (operation !== 'expense') {
      return {
        kind: 'fail',
        excelRow: raw.excelRow,
        reason: 'Secondary row must have an Expense amount',
        field: 'amount',
        raw: raw.cells,
        mapped,
      }
    }

    const dupKey = `sec|${date}|${norm(mapped.partyName)}|${amount}|${norm(mapped.bankType)}`
    if (fileDupKeys.has(dupKey)) {
      return { kind: 'skip', excelRow: raw.excelRow, reason: 'Duplicate Secondary in file', raw: raw.cells, mapped }
    }
    fileDupKeys.add(dupKey)

    // Party resolve (Secondary rows need vendor/agency for the Bill)
    const party = resolvePartyResolution(mapped.partyName, masters.vendorMaps)
    if (!isPartyMasterResolved(mapped.partyName, masters.vendorMaps)) {
      bumpVendorUnresolved(unresolvedVendorMap, mapped.partyName, raw.excelRow)
    }

    let secondarySiteId: string | undefined
    let mainSiteName: string | undefined
    let siteId: string | undefined
    if (mapped.siteName.trim()) {
      const ss = masters.secondarySitesByName.get(norm(mapped.siteName))
      if (ss) {
        secondarySiteId = ss.id
        mainSiteName = ss.mainSiteName
        siteId = ss.siteId
      } else {
        bumpSecondaryUnresolved(unresolvedSecondaryMap, mapped.siteName, raw.excelRow)
      }
    }

    const value: ValidatedSecondaryRow = {
      kind: 'secondary',
      excelRow: raw.excelRow,
      srNo: mapped.srNo,
      date,
      title: mapped.partyName.slice(0, 512),
      amount,
      bankType: mapped.bankType,
      bankId,
      vendorId: party.vendorId,
      agencyId: party.agencyId,
      siteName: mapped.siteName,
      secondarySiteId,
      siteId,
      mainSiteName,
      particular: mapped.particular,
      detailsT: mapped.detailsT,
      raw: raw.cells,
    }
    return { kind: 'ok', value, mapped }
  }

  // ---- Loan rows ----
  if (rowTypeLower === BANK_IMPORT_TYPE_LOAN) {
    const entityKey = resolveImportPartyKey({
      siteName: mapped.siteName,
      contractor: mapped.contractor,
      partyName: mapped.partyName,
    })
    // Prefer Party Name for loan title when Site is a Type placeholder (e.g. "Loan")
    // and Contractor is unrelated (e.g. "Hetvi" while Party is "Sera Investment").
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

    const dupKey = `loan|${date}|${norm(loanTitle)}|${amount}|${norm(mapped.bankType)}|${operation}`
    if (fileDupKeys.has(dupKey)) {
      return { kind: 'skip', excelRow: raw.excelRow, reason: 'Duplicate Loan in file', raw: raw.cells, mapped }
    }
    fileDupKeys.add(dupKey)

    const partyLookup = mapped.partyName.trim() || loanTitle
    const party = resolveLoanPartyResolution(partyLookup, masters.vendorMaps)
    if (!party.agencyId && !party.vendorId) {
      bumpVendorUnresolved(unresolvedVendorMap, partyLookup, raw.excelRow)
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
      bankType: mapped.bankType,
      bankId,
      fundingMode: 'bank',
      vendorId: party.vendorId,
      agencyId: party.agencyId,
      reference: mapped.ref || undefined,
      notes: notes?.slice(0, 4000),
      raw: raw.cells,
    }
    return { kind: 'ok', value, mapped }
  }

  // ---- Normal bank rows (Site, Investor, Entry, blank, ...) ----
  const bankKey = norm(mapped.bankType)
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

  // Party resolve for bank rows (optional — if unmatched, pause)
  const party = resolvePartyResolution(mapped.partyName, masters.vendorMaps)
  if (!isPartyMasterResolved(mapped.partyName, masters.vendorMaps)) {
    bumpVendorUnresolved(unresolvedVendorMap, mapped.partyName, raw.excelRow)
  }

  // Auto-link: Party matches an active loan and direction is a repayment → Loan register
  const loanParty = resolveLoanPartyResolution(mapped.partyName, masters.vendorMaps)
  const loanMatch = matchActiveLoanForRepayment(masters.activeLoans ?? [], {
    partyName: mapped.partyName,
    operation,
    vendorId: loanParty.vendorId,
    agencyId: loanParty.agencyId,
  })
  if (loanMatch) {
    const notes = mapped.detailsT ? `Subtitle: ${mapped.detailsT}` : undefined
    const loanValue: ValidatedLoanRow = {
      kind: 'loan',
      excelRow: raw.excelRow,
      srNo: mapped.srNo,
      date,
      title: mapped.partyName.slice(0, 512),
      partyName: mapped.partyName.slice(0, 512),
      operation,
      amount,
      bankType: mapped.bankType,
      bankId,
      fundingMode: 'bank',
      vendorId: loanParty.vendorId,
      agencyId: loanParty.agencyId,
      reference: mapped.ref || undefined,
      notes: notes?.slice(0, 4000),
      raw: raw.cells,
    }
    return { kind: 'ok', value: loanValue, mapped }
  }

  let categoryId: string | undefined
  let subCategoryIds: string[] | undefined
  if (operation === 'expense') {
    const particular = normalizePlaceholderCell(mapped.particular)
    const detailsT = normalizePlaceholderCell(mapped.detailsT)
    if (particular || detailsT) {
      const resolved = resolveExpenseCategoryIds(
        particular,
        detailsT,
        masters,
        categoryAliases,
        subCategoryAliases,
      )
      categoryId = resolved.categoryId
      subCategoryIds = resolved.subCategoryIds.length ? resolved.subCategoryIds : undefined
      if (particular && !categoryId) {
        bumpCategoryUnresolved(unresolvedCategoryMap, particular, raw.excelRow)
      }
      for (const detailAlias of resolved.unresolvedDetailAliases) {
        bumpSubCategoryUnresolved(
          unresolvedSubCategoryMap,
          particular,
          detailAlias,
          raw.excelRow,
          categoryId,
        )
      }
    }
  } else if (normalizePlaceholderCell(mapped.particular)) {
    const particular = normalizePlaceholderCell(mapped.particular)
    const detailsT = normalizePlaceholderCell(mapped.detailsT)
    const cat = masters.categoriesByName.get(norm(particular))
    if (cat) {
      categoryId = cat.id
      const detailAliases = splitDetailsSubAliases(detailsT)
      const ids: string[] = []
      for (const detailAlias of detailAliases) {
        const sub = masters.subCategoriesByKey.get(`${cat.id}::${norm(detailAlias)}`)
        if (sub && !ids.includes(sub.id)) ids.push(sub.id)
      }
      if (ids.length) subCategoryIds = ids
    }
  }

  // Site Name → siteId only when Type = Site (Secondary handled in its own branch)
  let siteId: string | undefined
  let refSiteId: string | undefined
  if (rowTypeLower === BANK_IMPORT_TYPE_SITE && mapped.siteName.trim()) {
    const siteKey = norm(mapped.siteName)
    const main = masters.sitesByName?.get(siteKey)
    if (main) {
      siteId = main.id
    } else {
      const ss = masters.secondarySitesByName.get(siteKey)
      if (ss) {
        siteId = ss.siteId
        refSiteId = ss.id
      }
    }
  }

  const notes = mapped.detailsT ? `Subtitle: ${mapped.detailsT}` : undefined
  const reference = mapped.ref || undefined
  const capexOpex = normalizeCapexOpex(mapped.capOp)

  const value: ValidatedBankRow = {
    kind: 'bank',
    excelRow: raw.excelRow,
    srNo: mapped.srNo,
    date,
    title: mapped.partyName.slice(0, 512),
    operation,
    amount,
    bankType: mapped.bankType,
    bankId,
    vendorId: party.vendorId,
    agencyId: party.agencyId,
    siteId,
    refSiteId,
    categoryId,
    subCategoryIds,
    reference: reference?.slice(0, 128),
    notes: notes?.slice(0, 4000),
    capexOpex,
    raw: raw.cells,
  }
  return { kind: 'ok', value, mapped }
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
