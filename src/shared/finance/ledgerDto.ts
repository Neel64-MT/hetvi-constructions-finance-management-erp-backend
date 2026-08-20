import type { BankEntryWithRelations } from '../../repositories/bankEntry.repository.js'
import type { CashEntryWithRelations } from '../../repositories/cashEntry.repository.js'
import { decimalToNumber, formatDateOnly } from '../finance/money.js'

export type RegisterType = 'bank' | 'cash'

export interface LedgerEntryDto {
  id: string
  registerType: RegisterType
  date: string
  title: string
  entryType: 'credit' | 'debit'
  amount: number
  entryClass: string
  flowType: 'income' | 'expense' | null
  source: string
  refundApply: boolean
  bankId?: string
  bankName?: string
  categoryId?: string
  categoryName?: string
  subCategoryId?: string
  subCategoryName?: string
  agencyId?: string
  agencyName?: string
  districtId?: string
  districtName?: string
  siteId?: string
  siteName?: string
  refSiteId?: string
  refSiteName?: string
  vendorId?: string
  vendorName?: string
  paymentByEmployeeId?: string
  paymentByEmployeeName?: string
  reference?: string
  notes?: string
  capexOpex?: string
  attachmentKey?: string
  previousBalance: number
  balanceAfter: number
  transferId?: string
  refundOfEntryId?: string
  refundedTotal?: number
  remainingRefundable?: number
  isFullyRefunded?: boolean
  refundEligible?: boolean
  createdAt: string
  updatedAt: string
}

export function mapBankEntry(row: BankEntryWithRelations): LedgerEntryDto {
  return {
    id: row.id,
    registerType: 'bank',
    date: formatDateOnly(row.date),
    title: row.title,
    entryType: row.entryType,
    amount: decimalToNumber(row.amount),
    entryClass: row.entryClass,
    flowType: row.flowType,
    source: row.source,
    refundApply: row.refundApply,
    bankId: row.bankId,
    bankName: row.bank.name,
    categoryId: row.categoryId ?? undefined,
    categoryName: row.category?.name,
    subCategoryId: row.subCategoryId ?? undefined,
    subCategoryName: row.subCategory?.name,
    agencyId: row.agencyId ?? undefined,
    agencyName: row.agency?.name,
    districtId: row.districtId ?? undefined,
    districtName: row.district?.name,
    vendorId: row.vendorId ?? undefined,
    vendorName: row.vendor?.name,
    siteId: row.siteId ?? undefined,
    siteName: row.site?.name,
    reference: row.reference ?? undefined,
    notes: row.notes ?? undefined,
    capexOpex: row.capexOpex ?? undefined,
    attachmentKey: row.attachmentKey ?? undefined,
    previousBalance: decimalToNumber(row.previousBalance),
    balanceAfter: decimalToNumber(row.balanceAfter),
    transferId: row.transferId ?? undefined,
    refundOfEntryId: row.refundOfEntryId ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export function mapCashEntry(row: CashEntryWithRelations): LedgerEntryDto {
  return {
    id: row.id,
    registerType: 'cash',
    date: formatDateOnly(row.date),
    title: row.title,
    entryType: row.entryType,
    amount: decimalToNumber(row.amount),
    entryClass: row.entryClass,
    flowType: row.flowType,
    source: row.source,
    refundApply: row.refundApply,
    categoryId: row.categoryId ?? undefined,
    categoryName: row.category?.name,
    subCategoryId: row.subCategoryId ?? undefined,
    subCategoryName: row.subCategory?.name,
    agencyId: row.agencyId ?? undefined,
    agencyName: row.agency?.name,
    districtId: row.districtId ?? undefined,
    districtName: row.district?.name,
    siteId: row.siteId ?? undefined,
    siteName: row.site?.name,
    refSiteId: row.refSiteId ?? undefined,
    refSiteName: row.refSite?.name,
    vendorId: row.vendorId ?? undefined,
    vendorName: row.vendor?.name,
    paymentByEmployeeId: row.paymentByEmployeeId ?? undefined,
    paymentByEmployeeName: row.paymentByEmployee?.name,
    reference: row.reference ?? undefined,
    notes: row.notes ?? undefined,
    capexOpex: row.capexOpex ?? undefined,
    attachmentKey: row.attachmentKey ?? undefined,
    previousBalance: decimalToNumber(row.previousBalance),
    balanceAfter: decimalToNumber(row.balanceAfter),
    transferId: row.transferId ?? undefined,
    refundOfEntryId: row.refundOfEntryId ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export function mergeSortLedgerEntries(
  items: LedgerEntryDto[],
  sortOrder: 'asc' | 'desc',
): LedgerEntryDto[] {
  const dir = sortOrder === 'asc' ? 1 : -1
  return items.slice().sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -dir : dir
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -dir : dir
    return a.id < b.id ? -dir : dir
  })
}
