import { describe, expect, it } from 'vitest'
import {
  OPERATING_LEDGER_FILTER,
  netPeriodSummaryFromOriginalsAndRefunds,
  periodSummaryFromEntryTypeGroups,
} from '../../src/services/finance/periodSummary.js'

describe('OPERATING_LEDGER_FILTER', () => {
  it('filters to operating income/expense only', () => {
    expect(OPERATING_LEDGER_FILTER.entryClass).toBe('operating')
    expect(OPERATING_LEDGER_FILTER.flowType.in).toEqual(['income', 'expense'])
  })
})

describe('periodSummaryFromEntryTypeGroups', () => {
  it('maps credit to income and debit to expense', () => {
    const summary = periodSummaryFromEntryTypeGroups([
      {
        entryType: 'credit',
        _sum: { amount: { toNumber: () => 100.5 } },
        _count: { _all: 2 },
      },
      {
        entryType: 'debit',
        _sum: { amount: { toNumber: () => 40 } },
        _count: { _all: 1 },
      },
    ])
    expect(summary).toEqual({
      incomeTotal: 100.5,
      expenseTotal: 40,
      incomeCount: 2,
      expenseCount: 1,
    })
  })
})

describe('netPeriodSummaryFromOriginalsAndRefunds', () => {
  it('removes fully refunded expense from expense total and count without adding income', () => {
    const summary = netPeriodSummaryFromOriginalsAndRefunds(
      [
        { id: 'inc-1', entryType: 'credit', amount: 250_000 },
        { id: 'exp-1', entryType: 'debit', amount: 10_000 },
      ],
      new Map([['exp-1', 10_000]]),
    )
    expect(summary).toEqual({
      incomeTotal: 250_000,
      expenseTotal: 0,
      incomeCount: 1,
      expenseCount: 0,
    })
  })

  it('keeps partial refund net on expense', () => {
    const summary = netPeriodSummaryFromOriginalsAndRefunds(
      [{ id: 'exp-1', entryType: 'debit', amount: 10_000 }],
      new Map([['exp-1', 4_000]]),
    )
    expect(summary).toEqual({
      incomeTotal: 0,
      expenseTotal: 6_000,
      incomeCount: 0,
      expenseCount: 1,
    })
  })

  it('nets income receipt refunds against income', () => {
    const summary = netPeriodSummaryFromOriginalsAndRefunds(
      [{ id: 'inc-1', entryType: 'credit', amount: 10_000 }],
      new Map([['inc-1', 10_000]]),
    )
    expect(summary).toEqual({
      incomeTotal: 0,
      expenseTotal: 0,
      incomeCount: 0,
      expenseCount: 0,
    })
  })
})
