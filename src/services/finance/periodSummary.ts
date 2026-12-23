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

/**
 * Net refunds for register KPIs (notebook rows stay; cards show net effect):
 * - Expense refund (credit, source=refund) reduces expense, not income
 * - Income/receipt refund (debit, source=refund) reduces income, not expense
 * Fully refunded originals drop out of both amount and count.
 */
export function netPeriodSummaryFromOriginalsAndRefunds(
  originals: Array<{ id: string; entryType: 'credit' | 'debit'; amount: number }>,
  refundedByOriginalId: Map<string, number>,
): PeriodSummary {
  let incomeTotal = 0
  let expenseTotal = 0
  let incomeCount = 0
  let expenseCount = 0

  for (const row of originals) {
    const refunded = refundedByOriginalId.get(row.id) ?? 0
    const remaining = round2(row.amount - refunded)
    if (remaining <= 0.0001) continue
    if (row.entryType === 'credit') {
      incomeTotal += remaining
      incomeCount += 1
    } else {
      expenseTotal += remaining
      expenseCount += 1
    }
  }

  return {
    incomeTotal: round2(incomeTotal),
    expenseTotal: round2(expenseTotal),
    incomeCount,
    expenseCount,
  }
}

/** @deprecated Prefer netPeriodSummaryFromOriginalsAndRefunds for accurate counts. */
export function netPeriodSummaryWithRefunds(base: PeriodSummary, refunds: PeriodSummary): PeriodSummary {
  return {
    incomeTotal: round2(Math.max(0, base.incomeTotal - refunds.expenseTotal)),
    expenseTotal: round2(Math.max(0, base.expenseTotal - refunds.incomeTotal)),
    incomeCount: base.incomeCount,
    expenseCount: base.expenseCount,
  }
}

function andWhere<T extends object>(where: T, extra: object): T {
  return { AND: [where, extra] } as T
}

async function nettedBankPeriodSummary(
  prisma: Awaited<typeof import('../../database/prisma.client.js')>['prisma'],
  bankWhere: Prisma.BankEntryWhereInput,
): Promise<PeriodSummary> {
  const nonRefundWhere = andWhere(bankWhere, { NOT: { source: 'refund' } })
  const originals = await prisma.bankEntry.findMany({
    where: nonRefundWhere,
    select: { id: true, entryType: true, amount: true },
  })
  const ids = originals.map((r) => r.id)
  const refundedByOriginalId = new Map<string, number>()
  if (ids.length > 0) {
    // Include refunds even when the refund date falls outside the filter range.
    const refundGroups = await prisma.bankEntry.groupBy({
      by: ['refundOfEntryId'],
      where: {
        deletedAt: null,
        source: 'refund',
        refundOfEntryId: { in: ids },
        ...(typeof bankWhere.bankId === 'string' ? { bankId: bankWhere.bankId } : {}),
      },
      _sum: { amount: true },
    })
    for (const g of refundGroups) {
      if (!g.refundOfEntryId) continue
      const refundedAmount = g._sum.amount ? decimalToNumber(g._sum.amount) : 0
      refundedByOriginalId.set(
        g.refundOfEntryId,
        round2((refundedByOriginalId.get(g.refundOfEntryId) ?? 0) + refundedAmount),
      )
    }
  }
  return netPeriodSummaryFromOriginalsAndRefunds(
    originals.map((r) => ({
      id: r.id,
      entryType: r.entryType,
      amount: decimalToNumber(r.amount),
    })),
    refundedByOriginalId,
  )
}

async function nettedCashPeriodSummary(
  prisma: Awaited<typeof import('../../database/prisma.client.js')>['prisma'],
  cashWhere: Prisma.CashEntryWhereInput,
): Promise<PeriodSummary> {
  const nonRefundWhere = andWhere(cashWhere, { NOT: { source: 'refund' } })
  const originals = await prisma.cashEntry.findMany({
    where: nonRefundWhere,
    select: { id: true, entryType: true, amount: true },
  })
  const ids = originals.map((r) => r.id)
  const refundedByOriginalId = new Map<string, number>()
  if (ids.length > 0) {
    const refundGroups = await prisma.cashEntry.groupBy({
      by: ['refundOfEntryId'],
      where: {
        deletedAt: null,
        source: 'refund',
        refundOfEntryId: { in: ids },
      },
      _sum: { amount: true },
    })
    for (const g of refundGroups) {
      if (!g.refundOfEntryId) continue
      const refundedAmount = g._sum.amount ? decimalToNumber(g._sum.amount) : 0
      refundedByOriginalId.set(
        g.refundOfEntryId,
        round2((refundedByOriginalId.get(g.refundOfEntryId) ?? 0) + refundedAmount),
      )
    }
  }
  return netPeriodSummaryFromOriginalsAndRefunds(
    originals.map((r) => ({
      id: r.id,
      entryType: r.entryType,
      amount: decimalToNumber(r.amount),
    })),
    refundedByOriginalId,
  )
}

export async function aggregatePeriodByEntryType(
  kind: 'bank' | 'cash',
  where: Prisma.BankEntryWhereInput | Prisma.CashEntryWhereInput,
  options?: { netRefunds?: boolean },
): Promise<PeriodSummary> {
  const { prisma } = await import('../../database/prisma.client.js')
  const netRefunds = options?.netRefunds === true

  if (kind === 'bank') {
    const bankWhere = where as Prisma.BankEntryWhereInput
    if (!netRefunds) {
      const groups = await prisma.bankEntry.groupBy({
        by: ['entryType'],
        where: bankWhere,
        _sum: { amount: true },
        _count: { _all: true },
      })
      return periodSummaryFromEntryTypeGroups(groups)
    }
    return nettedBankPeriodSummary(prisma, bankWhere)
  }

  const cashWhere = where as Prisma.CashEntryWhereInput
  if (!netRefunds) {
    const groups = await prisma.cashEntry.groupBy({
      by: ['entryType'],
      where: cashWhere,
      _sum: { amount: true },
      _count: { _all: true },
    })
    return periodSummaryFromEntryTypeGroups(groups)
  }
  return nettedCashPeriodSummary(prisma, cashWhere)
}
