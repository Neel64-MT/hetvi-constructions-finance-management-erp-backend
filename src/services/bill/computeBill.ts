import type { BillStatus } from '@prisma/client'
import { round2 } from '../../shared/finance/money.js'

export interface BillMath {
  totalAmount: number
  commissionAmount: number
  initialDueAmount: number
}

/**
 * Bill calculation rules (must match frontend/src/lib/calc.ts):
 *  - Commission = Net × Commission %.
 *  - Total = Net.
 *  - Receivable = Net − Commission.
 */
export function computeBill(input: {
  netAmount: number
  commissionPercent: number
}): BillMath {
  const net = round2(input.netAmount || 0)
  const commissionAmount = round2((net * (input.commissionPercent || 0)) / 100)
  const initialDueAmount = round2(net - commissionAmount)
  return { totalAmount: net, commissionAmount, initialDueAmount }
}

export function billStatusFor(initialDue: number, remaining: number): BillStatus {
  if (remaining <= 0.0001) return 'closed'
  if (remaining >= initialDue - 0.0001) return 'open'
  return 'partial'
}

const TOLERANCE = 0.01

export function assertAmountsWithinTolerance(
  provided: Partial<Pick<BillMath, 'commissionAmount' | 'initialDueAmount'>> & { netAmount?: number },
  computed: BillMath,
  netAmount: number,
): void {
  const checks: Array<[string, number | undefined, number]> = [
    ['netAmount', provided.netAmount, round2(netAmount)],
    ['commissionAmount', provided.commissionAmount, computed.commissionAmount],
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
