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
 *  - GST is ALWAYS on the full net amount, never after commission.
 *  - Total = net + GST (what we pay the party).
 *  - Commission and TDS both reduce the due amount, computed on net.
 */
export function computeBill(input: {
  netAmount: number
  gstPercent: number
  commissionPercent: number
  tdsPercent: number
}): BillMath {
  const net = round2(input.netAmount || 0)
  const gstAmount = round2((net * (input.gstPercent || 0)) / 100)
  const totalAmount = round2(net + gstAmount)
  const commissionAmount = round2((net * (input.commissionPercent || 0)) / 100)
  const tdsAmount = round2((net * (input.tdsPercent || 0)) / 100)
  const initialDueAmount = round2(net - commissionAmount - tdsAmount)
  return { gstAmount, totalAmount, commissionAmount, tdsAmount, initialDueAmount }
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
