import { prisma } from '../../database/prisma.client.js'
import type { LedgerEntryDto } from '../../shared/finance/ledgerDto.js'
import { decimalToNumber, round2 } from '../../shared/finance/money.js'
import {
  isRefundEligible,
  isRefundableOriginal,
} from '../../shared/finance/refundEligibility.js'

type RefundableRow = {
  id: string
  amount: { toNumber(): number }
  entryType: string
  entryClass: string
  flowType: string | null
  source: string
  refundApply: boolean
  billId: string | null
  refundOfEntryId: string | null
}

/** Add refund state to original refundable legs using one aggregate and one bill lookup. */
export async function attachRefundMetadata(
  register: 'bank' | 'cash',
  rows: RefundableRow[],
  dtos: LedgerEntryDto[],
): Promise<LedgerEntryDto[]> {
  const originals = rows.filter(isRefundableOriginal)
  if (originals.length === 0) return dtos

  const ids = originals.map((row) => row.id)
  const billIds = [
    ...new Set(
      originals
        .filter((row) => row.source === 'bill' && row.billId)
        .map((row) => row.billId!),
    ),
  ]
  const [refundGroups, bills] = await Promise.all([
    register === 'bank'
      ? prisma.bankEntry.groupBy({
          by: ['refundOfEntryId'],
          where: {
            refundOfEntryId: { in: ids },
            deletedAt: null,
            source: 'refund',
          },
          _sum: { amount: true },
        })
      : prisma.cashEntry.groupBy({
          by: ['refundOfEntryId'],
          where: {
            refundOfEntryId: { in: ids },
            deletedAt: null,
            source: 'refund',
          },
          _sum: { amount: true },
        }),
    billIds.length
      ? prisma.bill.findMany({
          where: { id: { in: billIds }, deletedAt: null },
          select: { id: true, refundApply: true },
        })
      : Promise.resolve([]),
  ])

  const refundedById = new Map(
    refundGroups.map((group) => [
      group.refundOfEntryId!,
      group._sum.amount ? decimalToNumber(group._sum.amount) : 0,
    ]),
  )
  const billsById = new Map(bills.map((bill) => [bill.id, bill]))
  const rowsById = new Map(originals.map((row) => [row.id, row]))

  return dtos.map((dto) => {
    const row = rowsById.get(dto.id)
    if (!row) return dto
    const refundedTotal = round2(refundedById.get(row.id) ?? 0)
    const remainingRefundable = Math.max(0, round2(row.amount.toNumber() - refundedTotal))
    return {
      ...dto,
      refundedTotal,
      remainingRefundable,
      isFullyRefunded: remainingRefundable <= 0.0001,
      refundEligible: isRefundEligible(
        row.source,
        row.billId ? (billsById.get(row.billId) ?? null) : null,
        row,
      ),
    }
  })
}
