export const CASH_ENTRY_IMPORT_RESOURCE = 'cash-entries'
export const CASH_ENTRY_IMPORT_MODULE = 'cash-entry-import'
export const CASH_ENTRY_IMPORT_LOG_MODULE = 'cash-entry-import-log'

/** Sheet1 header row (1-based). Rows 1–2 are title/summary. */
export const SHEET1_HEADER_ROW = 3

export const CASH_REGISTER_TITLE = 'Cash Payment Register'

/** Same columns as Bank Payment Register; Site header may be "Site" or "Site Name". */
export const CASH_SHEET1_HEADERS = [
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

/** Site column accepts either header name. */
export const SITE_HEADER_ALIASES = ['site name', 'site'] as const

export const CASH_SHEET1_IGNORED_STORAGE_COLUMNS = [
  'Ch No.',
  'Bank Type',
  'Sr.No (uniqueness only)',
] as const

export const CASH_SHEET1_MAPPING_WARNINGS = [
  'Ch No. and Bank Type are not stored on CashEntry',
  'Sr.No is used only for in-file uniqueness; duplicate Sr.No aborts the job',
  'Type=Loan creates Loan register + Cash entry (source=loan)',
  'Type=Investment/Investor/Upad creates Investment + Cash entry (source=investment)',
  'Loan/Investor match key: Site Name (if real) → Contractor → Party Name',
  'Site Name maps to Site or Reference Site for normal cash rows (whole value, e.g. Amethi-2 stays Amethi-2)',
  'Site Name values Investment, Loan, Upad, and similar Type labels are ignored (not mapped as sites)',
  'Ref maps to Employee (same master as Paymentor)',
  'Contractor maps to Vendor for normal rows; also used as Loan/Investor match fallback',
] as const

export type UnresolvedMasterAlias = {
  alias: string
  rowCount: number
  sampleRows: number[]
}

export type UnresolvedMastersBundle = {
  sites: UnresolvedMasterAlias[]
  secondarySites: UnresolvedMasterAlias[]
  vendors: UnresolvedMasterAlias[]
  employees: UnresolvedMasterAlias[]
  investors: UnresolvedMasterAlias[]
}

export const EMPTY_UNRESOLVED_MASTERS: UnresolvedMastersBundle = {
  sites: [],
  secondarySites: [],
  vendors: [],
  employees: [],
  investors: [],
}

export type ImportRawRow = {
  excelRow: number
  cells: Record<string, string>
}

export type CashSheet1MappedRow = {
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
  rowType: string
  ref: string
  paymentor: string
  capOp: string
  bankType: string
  cells: Record<string, string>
}

export type ValidatedCashImportRow = {
  kind: 'cash'
  excelRow: number
  srNo: string
  date: string
  title: string
  operation: 'income' | 'expense'
  amount: number
  categoryId?: string
  subCategoryIds?: string[]
  siteId?: string
  refSiteId?: string
  vendorId?: string
  paymentByEmployeeId?: string
  reference?: string
  notes?: string
  capexOpex: 'capex' | 'opex' | 'other'
  raw: Record<string, string>
}

export type ValidatedCashImportItem =
  | ValidatedCashImportRow
  | import('../bankEntryImport/types.js').ValidatedLoanRow
  | import('../bankEntryImport/types.js').ValidatedInvestmentImportRow
