import { describe, expect, it } from 'vitest'
import { OPERATING_LEDGER_FILTER, periodSummaryFromEntryTypeGroups } from '../../src/services/finance/periodSummary.js'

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
