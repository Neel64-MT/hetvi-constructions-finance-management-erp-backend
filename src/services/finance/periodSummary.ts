import type { Prisma } from '@prisma/client'
import { decimalToNumber, round2 } from '../../shared/finance/money.js'

export type PeriodSummary = {
  incomeTotal: number
  expenseTotal: number
  incomeCount: number
  expenseCount: number
}

/** Operating-only filter for register KPI summaries (excludes transfers/movements). */
export const OPERATING_LEDGER_FILTER = {
  entryClass: 'operating' as const,
  flowType: { in: ['income', 'expense'] as ('income' | 'expense')[] },
}

/**
 * Build period income/expense totals from entryType groupBy rows
 * (credit = income, debit = expense — matches frontend registerTotals).
 */
export function periodSummaryFromEntryTypeGroups(
  groups: Array<{
    entryType: 'credit' | 'debit'
    _sum: { amount: { toNumber(): number } | null }
    _count: { _all: number } | { id?: number } | number
  }>,
): PeriodSummary {
  let incomeTotal = 0
  let expenseTotal = 0
  let incomeCount = 0
  let expenseCount = 0

  for (const g of groups) {
    const amount = g._sum.amount ? decimalToNumber(g._sum.amount) : 0
    const count =
      typeof g._count === 'number'
        ? g._count
        : typeof (g._count as { _all?: number })._all === 'number'
          ? (g._count as { _all: number })._all
          : Number((g._count as { id?: number }).id ?? 0)

    if (g.entryType === 'credit') {
      incomeTotal += amount
      incomeCount += count
    } else {
      expenseTotal += amount
      expenseCount += count
    }
  }

  return {
    incomeTotal: round2(incomeTotal),
    expenseTotal: round2(expenseTotal),
    incomeCount,
    expenseCount,
  }
}

export async function aggregatePeriodByEntryType(
  kind: 'bank' | 'cash',
  where: Prisma.BankEntryWhereInput | Prisma.CashEntryWhereInput,
): Promise<PeriodSummary> {
  const { prisma } = await import('../../database/prisma.client.js')
  if (kind === 'bank') {
    const groups = await prisma.bankEntry.groupBy({
      by: ['entryType'],
      where: where as Prisma.BankEntryWhereInput,
      _sum: { amount: true },
      _count: { _all: true },
    })
    return periodSummaryFromEntryTypeGroups(groups)
  }
  const groups = await prisma.cashEntry.groupBy({
    by: ['entryType'],
    where: where as Prisma.CashEntryWhereInput,
    _sum: { amount: true },
    _count: { _all: true },
  })
  return periodSummaryFromEntryTypeGroups(groups)
}
