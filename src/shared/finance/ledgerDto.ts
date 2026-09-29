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
  /** @deprecated Prefer subCategoryIds — first assigned sub for compatibility. */
  subCategoryId?: string
  /** @deprecated Prefer subCategoryNames — first assigned sub for compatibility. */
  subCategoryName?: string
  subCategoryIds?: string[]
  subCategoryNames?: string[]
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

function mapEntrySubCategories(
  rows?: { subCategoryId: string; subCategory?: { id: string; name: string } | null }[],
): { subCategoryIds: string[]; subCategoryNames: string[]; subCategoryId?: string; subCategoryName?: string } {
  const subs = rows ?? []
  const subCategoryIds = subs.map((r) => r.subCategoryId)
  const subCategoryNames = subs.map((r) => r.subCategory?.name).filter((n): n is string => Boolean(n))
  return {
    subCategoryIds,
    subCategoryNames,
    subCategoryId: subCategoryIds[0],
    subCategoryName: subCategoryNames[0],
  }
}

export function mapBankEntry(row: BankEntryWithRelations): LedgerEntryDto {
  const subs = mapEntrySubCategories(row.entrySubCategories)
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
    ...subs,
    agencyId: row.agencyId ?? undefined,
    agencyName: row.agency?.name,
    districtId: row.districtId ?? undefined,
    districtName: row.district?.name,
    vendorId: row.vendorId ?? undefined,
    vendorName: row.vendor?.name,
    siteId: row.siteId ?? undefined,
    siteName: row.site?.name,
    refSiteId: row.refSiteId ?? undefined,
    refSiteName: row.refSite?.name,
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
  const subs = mapEntrySubCategories(row.entrySubCategories)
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
    ...subs,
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
