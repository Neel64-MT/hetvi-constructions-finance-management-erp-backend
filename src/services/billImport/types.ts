export const BILL_IMPORT_RESOURCE = 'bills'
export const BILL_IMPORT_MODULE = 'bill-import'
export const BILL_IMPORT_LOG_MODULE = 'bill-import-log'

export const BILL_REGISTER_TITLE = 'Bill Register'

/** Canonical column keys after header detection. */
export const BILL_REGISTER_COLUMNS = [
  'date',
  'party',
  'ref',
  'site',
  'billNo',
  'item',
  'purchase',
  'gst',
  'total',
  'commissionPercent',
  'commission',
  'receivable',
  'paymentDate',
  'paid',
  'received',
  'receiveDate',
  'pending',
] as const

export type BillRegisterColumn = (typeof BILL_REGISTER_COLUMNS)[number]

export const DEFAULT_BILL_GST_PERCENT = 18

export type UnresolvedAgencyAlias = {
  alias: string
  rowCount: number
  sampleRows: number[]
}

export type UnresolvedAgenciesBundle = {
  agencies: UnresolvedAgencyAlias[]
  /** Excel Site names with no matching Site master. */
  sites: UnresolvedAgencyAlias[]
}

export const EMPTY_UNRESOLVED_AGENCIES: UnresolvedAgenciesBundle = {
  agencies: [],
  sites: [],
}

export type ImportRawRow = {
  excelRow: number
  cells: Record<string, string>
}

export type BillRegisterMappedRow = {
  excelRow: number
  dateRaw: string
  date: string
  partyName: string
  reference: string
  siteName: string
  billNoRaw: string
  billNumber: string
  itemName: string
  totalRaw: string
  totalAmount: number
  commissionPercentRaw: string
  commissionPercent: number
  paymentDateRaw: string
  paymentDate: string | null
  paidRaw: string
  paidAmount: number | null
  receivedRaw: string
  receivedAmount: number | null
  receiveDateRaw: string
  receiveDate: string | null
  cells: Record<string, string>
}

export type ValidatedBillImportRow = BillRegisterMappedRow & {
  /** Resolved Vendor master id (Excel Party). */
  vendorId: string
  /** Resolved Site master id (Excel Site). */
  siteId: string
  agencyId: string
  districtId: string | null
  netAmount: number
  gstPercent: number
  math: {
    gstAmount: number
    totalAmount: number
    commissionAmount: number
    tdsAmount: number
    initialDueAmount: number
  }
}

export type AgencyAliasMap = Record<string, string>
