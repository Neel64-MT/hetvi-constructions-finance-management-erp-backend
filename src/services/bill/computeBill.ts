import type { BillStatus } from '@prisma/client'
import { round2 } from '../../shared/finance/money.js'

export interface BillMath {
  gstAmount: number
  totalAmount: number
  commissionAmount: number
  tdsAmount: number
  initialDueAmount: number
}

/**
 * Bill calculation rules (must match frontend/src/lib/calc.ts):
 *  - Net base: commission first, then GST and TDS on net − commission.
 *  - Total base: GST on net, commission on total, TDS on net.
 *  - Total = net + calculated GST.
 *  - Receivable = Total − commission − TDS.
 */
export function computeBill(input: {
  netAmount: number
  gstPercent: number
  commissionPercent: number
  tdsPercent: number
  commissionBase?: 'net' | 'total'
}): BillMath {
  const net = round2(input.netAmount || 0)
  const commissionBase = input.commissionBase === 'net' ? 'net' : 'total'
  const commissionRate = input.commissionPercent || 0
  const gstRate = input.gstPercent || 0
  const netCommission = round2((net * commissionRate) / 100)
  const afterCommission = commissionBase === 'net' ? round2(net - netCommission) : net
  const gstAmount = round2((afterCommission * gstRate) / 100)
  const totalAmount = round2(net + gstAmount)
  const commissionAmount = commissionBase === 'net'
    ? netCommission
    : round2((totalAmount * commissionRate) / 100)
  const tdsBase = commissionBase === 'net' ? afterCommission : net
  const tdsAmount = round2((tdsBase * (input.tdsPercent || 0)) / 100)
  const initialDueAmount = round2(totalAmount - commissionAmount - tdsAmount)
  return { gstAmount, totalAmount, commissionAmount, tdsAmount, initialDueAmount }
}

/** Derive net (purchase) from GST-inclusive total. */
export function netFromInclusiveTotal(totalAmount: number, gstPercent: number): number {
  const rate = gstPercent || 0
  if (rate <= 0) return round2(totalAmount)
  return round2(totalAmount / (1 + rate / 100))
}

export function billStatusFor(initialDue: number, remaining: number): BillStatus {
  if (remaining <= 0.0001) return 'closed'
  if (remaining >= initialDue - 0.0001) return 'open'
  return 'partial'
}

const TOLERANCE = 0.01

export function assertAmountsWithinTolerance(
  provided: Partial<BillMath> & { netAmount?: number },
  computed: BillMath,
  netAmount: number,
): void {
  const checks: Array<[string, number | undefined, number]> = [
    ['netAmount', provided.netAmount, round2(netAmount)],
    ['gstAmount', provided.gstAmount, computed.gstAmount],
    ['totalAmount', provided.totalAmount, computed.totalAmount],
    ['commissionAmount', provided.commissionAmount, computed.commissionAmount],
    ['tdsAmount', provided.tdsAmount, computed.tdsAmount],
    ['initialDueAmount', provided.initialDueAmount, computed.initialDueAmount],
  ]
  for (const [field, value, expected] of checks) {
    if (value === undefined) continue
    if (Math.abs(round2(value) - expected) > TOLERANCE) {
      const err = new Error(`Field ${field} diverges from server calculation`) as Error & {
        field: string
        expected: number
        received: number
      }
      err.field = field
      err.expected = expected
      err.received = round2(value)
      throw err
    }
  }
}
