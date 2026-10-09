import { describe, expect, it } from 'vitest'
import { computeBill } from '../../src/services/bill/computeBill.js'
import { isSecondaryRowType } from '../../src/services/bankEntryImport/types.js'
import {
  BS_UNASSIGNED_PARTY_ID,
  htcLoanAdvanceLine,
  isLoanAdvanceCategoryName,
  loanAdvanceCategoryLines,
  secondaryAssetLines,
} from '../../src/services/dashboard/dashboardReports.service.js'

const dec = (n: number) => ({ toNumber: () => n })

function secondaryBill(net: number, commissionPercent: number) {
  return computeBill({ netAmount: net, commissionPercent })
}

describe('isSecondaryRowType', () => {
  it('accepts Second and Secondary in any case / spacing', () => {
    for (const t of ['Second', 'SECONDARY', ' secondary ', 'second']) {
      expect(isSecondaryRowType(t)).toBe(true)
    }
  })

  it('rejects other types', () => {
    for (const t of ['Site', 'Sec', 'Secondry', '', null, undefined]) {
      expect(isSecondaryRowType(t)).toBe(false)
    }
  })
})

describe('Secondary bill commission on Net Amount', () => {
  it.each([
    [100, 0, 0, 100],
    [100, 5, 5, 95],
    [100, 10, 10, 90],
  ])('net %d at %d%% → commission %d, asset %d', (net, pct, commission, asset) => {
    const math = secondaryBill(net, pct)
    expect(math.commissionAmount).toBe(commission)
    expect(net - math.commissionAmount).toBe(asset)
    expect(math.initialDueAmount).toBe(asset)
  })
})

describe('secondaryAssetLines', () => {
  it('aggregates Net − Commission per party and never includes commission', () => {
    const lines = secondaryAssetLines([
      { agencyId: 'a1', agency: { name: 'Alpha' }, netAmount: dec(100), commissionAmount: dec(5) },
      { agencyId: 'a1', agency: { name: 'Alpha' }, netAmount: dec(200), commissionAmount: dec(10) },
      { agencyId: null, agency: null, netAmount: dec(50), commissionAmount: dec(0) },
    ])
    expect(lines).toEqual([
      { id: 'a1', name: 'Alpha', value: 285 },
      { id: BS_UNASSIGNED_PARTY_ID, name: 'Unassigned', value: 50 },
    ])
    const assetTotal = lines.reduce((s, l) => s + l.value, 0)
    expect(assetTotal + 15).toBe(350)
  })

  it('returns no lines when there are no secondary bills', () => {
    expect(secondaryAssetLines([])).toEqual([])
  })
})

describe('htcLoanAdvanceLine', () => {
  it('is Σ Expense − Σ Income under the name HTC', () => {
    expect(
      htcLoanAdvanceLine([
        { flowType: 'expense', _sum: { amount: dec(1000) }, _count: { _all: 2 } },
        { flowType: 'income', _sum: { amount: dec(400) }, _count: { _all: 1 } },
      ]),
    ).toEqual({ id: 'htc', name: 'HTC', value: 600 })
  })

  it('is omitted when there are no HTC entries', () => {
    expect(htcLoanAdvanceLine([])).toBeNull()
  })
})

describe('isLoanAdvanceCategoryName', () => {
  it('matches FDR and Unsecured Loans in any case / spacing', () => {
    for (const n of ['FDR', ' fdr ', 'Unsecured Loans', 'UNSECURED LOANS']) {
      expect(isLoanAdvanceCategoryName(n)).toBe(true)
    }
  })

  it('rejects other categories', () => {
    for (const n of ['Tender', 'Commission', 'Unsecured Loan', '', null, undefined]) {
      expect(isLoanAdvanceCategoryName(n)).toBe(false)
    }
  })
})

describe('loanAdvanceCategoryLines', () => {
  it('is Σ Expense − Σ Income per category, named after the category', () => {
    const names = new Map([['fdr', 'FDR'], ['ul', 'Unsecured Loans']])
    const lines = loanAdvanceCategoryLines(
      [
        { categoryId: 'fdr', flowType: 'expense', entryType: 'debit', _sum: { amount: dec(501) } },
        { categoryId: 'fdr', flowType: 'income', entryType: 'credit', _sum: { amount: dec(3050) } },
        { categoryId: 'ul', flowType: 'expense', entryType: 'debit', _sum: { amount: dec(100) } },
      ],
      names,
    )
    expect(lines).toEqual([
      { id: 'fdr', categoryId: 'fdr', name: 'FDR', value: -2549 },
      { id: 'ul', categoryId: 'ul', name: 'Unsecured Loans', value: 100 },
    ])
  })

  it('ignores refund-style rows (income debit / expense credit)', () => {
    expect(
      loanAdvanceCategoryLines(
        [{ categoryId: 'fdr', flowType: 'income', entryType: 'debit', _sum: { amount: dec(10) } }],
        new Map([['fdr', 'FDR']]),
      ),
    ).toEqual([])
  })
})
