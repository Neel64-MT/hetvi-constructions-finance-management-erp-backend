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
  'Ref',
  'Paymentor',
  'CAP/OP',
  'Bank Type',
] as const

export type Sheet1Header = (typeof SHEET1_HEADERS)[number]

/** Stored on job.mapping.warnings — not persisted onto BankEntry */
export const SHEET1_IGNORED_STORAGE_COLUMNS = [
  'Contractor',
  'Site Name',
  'Paymentor',
  'Ch No.',
  'Sr.No (uniqueness only)',
] as const

export const SHEET1_MAPPING_WARNINGS = [
  'Contractor is ignored for v1 (no Vendor on BankEntry)',
  'Site Name, Paymentor, and Ch No. are not stored on BankEntry',
  'Sr.No is used only for in-file uniqueness; duplicate Sr.No aborts the job',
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
  ref: string
  paymentor: string
  capOp: string
  bankType: string
  cells: Record<string, string>
}

export type ValidatedImportRow = {
  excelRow: number
  srNo: string
  date: string
  title: string
  operation: 'income' | 'expense'
  amount: number
  bankType: string
  bankId: string
  categoryId?: string
  subCategoryId?: string
  reference?: string
  notes?: string
  capexOpex: 'capex' | 'opex' | 'other'
  raw: Record<string, string>
}

export type UnresolvedBankAlias = {
  alias: string
  rowCount: number
  sampleRows: number[]
}
