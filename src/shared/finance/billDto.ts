import type { Bill, BillSettlement } from '@prisma/client'
import { decimalToNumber, formatDateOnly, round2 } from '../finance/money.js'
import type { BillWithRelations } from '../../repositories/bill.repository.js'
import type { SettlementWithRelations } from '../../repositories/billSettlement.repository.js'

export interface BillSettlementDto {
  id: string
  billId: string
  date: string
  title: string
  amount: number
  mode: 'bank' | 'cash'
  bankId?: string | null
  bankName?: string
  notes?: string
  linkedCashEntryId?: string | null
  linkedBankEntryId?: string | null
  createdAt: string
  updatedAt: string
}

export interface BillDto {
  id: string
  direction: 'inward' | 'outward'
  date: string
  reference?: string
  agencyId?: string | null
  agencyName?: string
  districtId?: string | null
  districtName?: string
  siteName?: string | null
  itemName?: string | null
  netAmount: number
  totalAmount: number
  commissionPercent: number
  commissionAmount: number
  billKind: 'purchase' | 'service'
  initialDueAmount: number
  remainingAmount: number
  paidAmount: number
  outstandingAmount: number
  status: 'open' | 'partial' | 'closed'
  refundApply: boolean
  isSecondary: boolean
  notes?: string
  settlements?: BillSettlementDto[]
  createdAt: string
  updatedAt: string
}

type BillListRow = Bill & {
  agency?: { id: string; name: string } | null
  district?: { id: string; name: string } | null
}

export function mapSettlement(
  row: SettlementWithRelations | BillSettlement,
): BillSettlementDto {
  const withBank = row as SettlementWithRelations
  return {
    id: row.id,
    billId: row.billId,
    date: formatDateOnly(row.date),
    title: row.title,
    amount: decimalToNumber(row.amount),
    mode: row.mode,
    bankId: row.bankId,
    bankName: withBank.bank?.name,
    notes: row.notes ?? undefined,
    linkedCashEntryId: row.linkedCashEntryId,
    linkedBankEntryId: row.linkedBankEntryId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export function mapBill(
  row: BillWithRelations | BillListRow,
  options?: { includeSettlements?: boolean },
): BillDto {
  const initialDue = decimalToNumber(row.initialDueAmount)
  const remaining = decimalToNumber(row.remainingAmount)
  const paidAmount = round2(initialDue - remaining)
  const base: BillDto = {
    id: row.id,
    direction: row.direction,
    date: formatDateOnly(row.date),
    reference: row.reference ?? undefined,
    agencyId: row.agencyId,
    agencyName: row.agency?.name,
    districtId: row.districtId,
    districtName: row.district?.name,
    siteName: row.siteName,
    itemName: row.itemName,
    netAmount: decimalToNumber(row.netAmount),
    totalAmount: decimalToNumber(row.totalAmount),
    commissionPercent: decimalToNumber(row.commissionPercent),
    commissionAmount: decimalToNumber(row.commissionAmount),
    billKind: row.billKind,
    initialDueAmount: initialDue,
    remainingAmount: remaining,
    paidAmount,
    outstandingAmount: remaining,
    status: row.status,
    refundApply: row.refundApply,
    isSecondary: row.isSecondary,
    notes: row.notes ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }

  if (options?.includeSettlements !== false && 'settlements' in row && row.settlements) {
    base.settlements = row.settlements.map(mapSettlement)
  }

  return base
}
