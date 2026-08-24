export const BANK_ENTRY_IMPORT_RESOURCE = 'bank-entries'
export const BANK_ENTRY_IMPORT_MODULE = 'bank-entry-import'

/** Sheet1 header row (1-based excel row index). Rows 1–2 are title/summary. */
export const SHEET1_HEADER_ROW = 3

export const SHEET1_HEADERS = [
  'Sr.No',
  'Date',
  'Ch No.',
  'Party Name',
  'Income',
  'Expense',
  'Particular',
  'Details-T',
  'Contractor',
  'Site Name',
  'Type',
  'Ref',
  'Paymentor',
  'CAP/OP',
  'Bank Type',
] as const

/**
 * Type column values and their routing:
 *  Secondary → Bill Register (commission left at 0 for the user to enter; not a BankEntry)
 *  TRF       → bank↔cash transfer (not a BankEntry, excluded from P&L)
 *  Loan      → Loan register (create loan or add repayment; linked bank entry)
 *  Site      → normal BankEntry; Excel Site Name → BankEntry.siteId
 *  anything else (Investor, Entry, blank) → normal BankEntry without site assignment
 */
export const BANK_IMPORT_TYPE_SECONDARY = 'secondary'
export const BANK_IMPORT_TYPE_TRF = 'trf'
export const BANK_IMPORT_TYPE_LOAN = 'loan'
export const BANK_IMPORT_TYPE_SITE = 'site'

export type Sheet1Header = (typeof SHEET1_HEADERS)[number]

/** Stored on job.mapping.warnings — not persisted onto BankEntry */
export const SHEET1_IGNORED_STORAGE_COLUMNS = [
  'Contractor',
  'Paymentor',
  'Ch No.',
  'Sr.No (uniqueness only)',
] as const

export const SHEET1_MAPPING_WARNINGS = [
  'Contractor and Paymentor are not stored on BankEntry',
  'Ch No. is not stored on BankEntry',
  'Sr.No is used only for in-file uniqueness; duplicate Sr.No aborts the job',
  'Type=Secondary rows are routed to Bill Register with commission left blank for the user to enter',
  'Type=TRF rows are created as bank↔cash transfers (excluded from P&L)',
  'Type=Loan rows create or update loans in Loan register with a linked bank entry',
  'Type=Site rows assign BankEntry.siteId from Site Name (Site / Secondary Site master)',
  'Rows whose Party Name matches an active loan may be posted as loan repayments (any Type)',
] as const

export const DEFAULT_CASH_SKIP_KEYWORDS = [
  'by cash',
  'cash dr',
  'cash cr',
  'cash transfer',
  'cash ledger',
  'cash w/d',
  'cash w/d.',
  'cash withdrawal',
] as const

export type ImportRawRow = {
  excelRow: number
  cells: Record<string, string>
}

export type Sheet1MappedRow = {
  excelRow: number
  srNo: string
  dateRaw: string
  date: string
  chNo: string
  partyName: string
  incomeRaw: string
  expenseRaw: string
  particular: string
  detailsT: string
  contractor: string
  siteName: string
  /** Raw value from the Type column — e.g. "Site", "Secondary", "TRF", "Investor", etc. */
  rowType: string
  ref: string
  paymentor: string
  capOp: string
  bankType: string
  cells: Record<string, string>
}

/** A normal bank-register row (not Secondary, not TRF). */
export type ValidatedBankRow = {
  kind: 'bank'
  excelRow: number
  srNo: string
  date: string
  title: string
  operation: 'income' | 'expense'
  amount: number
  bankType: string
  bankId?: string
  vendorId?: string
  agencyId?: string
  /** Main site resolved from Excel Site Name */
  siteId?: string
  categoryId?: string
  subCategoryId?: string
  reference?: string
  notes?: string
  capexOpex: 'capex' | 'opex' | 'other'
  raw: Record<string, string>
}

/** A Secondary row that should be routed to Bill Register. */
export type ValidatedSecondaryRow = {
  kind: 'secondary'
  excelRow: number
  srNo: string
  date: string
  /** Party Name → vendor title */
  title: string
  /** Expense amount */
  amount: number
  bankType: string
  bankId?: string
  /** Resolved vendor id (for bill agencyId when matched via vendor). */
  vendorId?: string
  /** Resolved agency id when Party matched Agency master only. */
  agencyId?: string
  /** Site Name column value — typically a secondary site name */
  siteName: string
  secondarySiteId?: string
  /** Parent main site name stored on Bill.siteName for P&L rollup */
  mainSiteName?: string
  particular: string
  detailsT: string
  raw: Record<string, string>
}

/** A TRF row that should become a bank↔cash transfer. */
export type ValidatedTrfRow = {
  kind: 'trf'
  excelRow: number
  srNo: string
  date: string
  title: string
  /** income → cashToBank, expense → bankToCash */
  operation: 'income' | 'expense'
  amount: number
  bankType: string
  bankId?: string
  reference?: string
  raw: Record<string, string>
}

/** A Loan row routed to Loan Register (disbursement or repayment). */
export type ValidatedLoanRow = {
  kind: 'loan'
  excelRow: number
  srNo: string
  date: string
  title: string
  operation: 'income' | 'expense'
  amount: number
  bankType: string
  bankId?: string
  vendorId?: string
  agencyId?: string
  reference?: string
  notes?: string
  raw: Record<string, string>
}

export type ValidatedImportRow = ValidatedBankRow | ValidatedSecondaryRow | ValidatedTrfRow | ValidatedLoanRow

export type UnresolvedBankAlias = {
  alias: string
  rowCount: number
  sampleRows: number[]
}

export type UnresolvedVendorAlias = {
  alias: string
  rowCount: number
  sampleRows: number[]
}

export type UnresolvedSecondarySiteAlias = {
  alias: string
  rowCount: number
  sampleRows: number[]
}
