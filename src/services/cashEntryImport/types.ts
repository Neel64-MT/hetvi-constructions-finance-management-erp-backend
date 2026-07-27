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
  'Contractor maps to Vendor; Paymentor maps to Employee',
  'Site Name = main site; Ref = secondary site from Secondary Site master',
  'When Ref differs from Site Name, both are stored as siteId + refSiteId',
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
}

export const EMPTY_UNRESOLVED_MASTERS: UnresolvedMastersBundle = {
  sites: [],
  secondarySites: [],
  vendors: [],
  employees: [],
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
  ref: string
  paymentor: string
  capOp: string
  bankType: string
  cells: Record<string, string>
}

export type ValidatedCashImportRow = {
  excelRow: number
  srNo: string
  date: string
  title: string
  operation: 'income' | 'expense'
  amount: number
  categoryId?: string
  subCategoryId?: string
  siteId?: string
  refSiteId?: string
  vendorId?: string
  paymentByEmployeeId?: string
  reference?: string
  notes?: string
  capexOpex: 'capex' | 'opex' | 'other'
  raw: Record<string, string>
}
