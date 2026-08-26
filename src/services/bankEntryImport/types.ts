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
 *  Secondary → Bill Register (commission left at 0) + BankEntry with siteId from secondary’s parent main site
 *  TRF       → bank↔cash transfer (not a BankEntry, excluded from P&L)
 *  Loan      → Loan register (create loan or add repayment; linked bank entry)
 *  Site      → normal BankEntry; Excel Site Name → BankEntry.siteId
 *  Investment → Investment module + Cash (no BankEntry; Site Name ignored for now)
 *  Upad      → Investment payout + Cash (no BankEntry)
 *  anything else (Investor, Entry, blank) → normal BankEntry without site assignment
 */
export const BANK_IMPORT_TYPE_SECONDARY = 'secondary'
export const BANK_IMPORT_TYPE_TRF = 'trf'
export const BANK_IMPORT_TYPE_LOAN = 'loan'
export const BANK_IMPORT_TYPE_SITE = 'site'
export const BANK_IMPORT_TYPE_INVESTMENT = 'investment'
export const BANK_IMPORT_TYPE_UPAD = 'upad'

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
  'Type=Secondary rows create a BankEntry (Site = parent main site) and a Bill with commission left blank',
  'Type=TRF rows are created as bank↔cash transfers (excluded from P&L)',
  'Type=Loan rows create or update loans in Loan register with a linked bank entry',
  'Type=Investment rows create Investment + Cash (not Bank Register; Site Name ignored for now)',
  'Type=Upad rows deduct Investment remaining and create a Cash expense',
  'Type=Site rows assign BankEntry.siteId from Site Name (Site / Secondary Site master)',
  'Expense rows: Particular → Expense Category; Details-T → Expense Sub Category(ies); comma = multiple (blank/- skips both)',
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
  /** Secondary site when Site Name matched Secondary Site master (Type=Site) */
  refSiteId?: string
  categoryId?: string
  subCategoryIds?: string[]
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
  /** Parent main site id — assigned on BankEntry.siteId so Bank Register Site column shows it */
  siteId?: string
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

/** Investment capital (deposit) or return/UPAD (payout) — Cash only, no BankEntry. */
export type ValidatedInvestmentImportRow = {
  kind: 'investment'
  excelRow: number
  srNo: string
  date: string
  title: string
  /** income = capital in; expense = return or UPAD payout */
  operation: 'income' | 'expense'
  amount: number
  investorId?: string
  partyAlias: string
  /** True when Excel Type is Upad (payout remarks). */
  isUpad: boolean
  reference?: string
  notes?: string
  raw: Record<string, string>
}

export type ValidatedImportRow =
  | ValidatedBankRow
  | ValidatedSecondaryRow
  | ValidatedTrfRow
  | ValidatedLoanRow
  | ValidatedInvestmentImportRow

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

export type UnresolvedInvestorAlias = UnresolvedVendorAlias

export type UnresolvedSecondarySiteAlias = {
  alias: string
  rowCount: number
  sampleRows: number[]
}

/** Unique Excel Particular value needing Expense Category mapping. */
export type UnresolvedCategoryAlias = {
  alias: string
  rowCount: number
  sampleRows: number[]
}

/** Unique Excel Particular + Details-T pair needing Expense Sub Category mapping. */
export type UnresolvedSubCategoryAlias = {
  particularAlias: string
  alias: string
  /** Set when Particular already matched an existing Category by name. */
  categoryId?: string
  rowCount: number
  sampleRows: number[]
}

/** Stored on job.mapping — resolved Excel Particular → categoryId. */
export type CategoryAliasMap = Record<string, string>

/** Stored on job.mapping — resolved Excel Particular::Details-T → ids. */
export type SubCategoryAliasMap = Record<
  string,
  { categoryId: string; subCategoryId: string }
>
