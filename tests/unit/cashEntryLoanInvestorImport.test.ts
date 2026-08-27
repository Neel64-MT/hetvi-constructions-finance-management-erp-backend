import { describe, expect, it } from 'vitest'
import { classifyCashSheet1Row } from '../../src/services/cashEntryImport/validate.js'
import type { CashMasterLookupMaps } from '../../src/services/cashEntryImport/masterResolve.js'
import type { ImportRawRow } from '../../src/services/cashEntryImport/types.js'
import type { UnresolvedMasterAlias } from '../../src/services/cashEntryImport/types.js'

function raw(excelRow: number, cells: Record<string, string>): ImportRawRow {
  return { excelRow, cells }
}

function masters(partial?: Partial<CashMasterLookupMaps>): CashMasterLookupMaps {
  return {
    categoriesByName: new Map(),
    subCategoriesByKey: new Map(),
    sitesByName: new Map([['amethi', { id: 'site-1', name: 'Amethi' }]]),
    sitesByParentChild: new Map(),
    sitesByCompositeLabel: new Map(),
    secondarySitesByMainAndName: new Map(),
    secondarySitesByMainNameAndRefName: new Map(),
    secondarySiteAliasesByName: new Map(),
    secondarySitesByNameOnly: new Map(),
    vendorsByName: new Map([['aaa party', { id: 'ven-1', name: 'AAA Party' }]]),
    agenciesByName: new Map(),
    employeesByName: new Map(),
    investorsByName: new Map([['kanubhai', { id: 'inv-k', name: 'kanubhai' }]]),
    siteAliasesByName: new Map(),
    vendorAliasesByName: new Map(),
    employeeAliasesByName: new Map(),
    ...partial,
  }
}

describe('classifyCashSheet1Row Type routing', () => {
  it('routes Type=Loan with Contractor match key', () => {
    const unresolvedVendors = new Map<string, UnresolvedMasterAlias>()
    const outcome = classifyCashSheet1Row(
      raw(6, {
        'Sr.No': '6',
        Date: '05-01-2026',
        'Party Name': 'AAA Party',
        Income: '5',
        Expense: '',
        Contractor: 'Pratik',
        'Site Name': 'Loan',
        Type: 'Loan',
        Ref: 'AAA',
      }),
      masters(),
      new Set(),
      new Map(),
      {},
      unresolvedVendors,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.kind).toBe('loan')
      if (outcome.value.kind === 'loan') {
        expect(outcome.value.title).toBe('Pratik')
        expect(outcome.value.fundingMode).toBe('cash')
        expect(outcome.value.vendorId).toBe('ven-1')
        expect(outcome.value.agencyId).toBeUndefined()
        expect(outcome.value.operation).toBe('income')
      }
    }
  })

  it('routes Type=Loan to Agency when party exists in Agency Master', () => {
    const unresolvedVendors = new Map<string, UnresolvedMasterAlias>()
    const outcome = classifyCashSheet1Row(
      raw(7, {
        'Sr.No': '7',
        Date: '05-01-2026',
        'Party Name': 'Sera Investment',
        Income: '10',
        Expense: '',
        Contractor: '-',
        'Site Name': 'Loan',
        Type: 'Loan',
        Ref: 'R1',
      }),
      masters({
        agenciesByName: new Map([
          ['sera investment', { id: 'agy-sera', name: 'Sera Investment' }],
        ]),
        vendorsByName: new Map([
          ['sera investment', { id: 'ven-sera', name: 'Sera Investment' }],
        ]),
      }),
      new Set(),
      new Map(),
      {},
      unresolvedVendors,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'loan') {
      expect(outcome.value.agencyId).toBe('agy-sera')
      expect(outcome.value.vendorId).toBeUndefined()
      expect(outcome.value.fundingMode).toBe('cash')
    }
  })

  it('routes Type=Investment using Contractor when Site is placeholder', () => {
    const unresolvedInvestors = new Map<string, UnresolvedMasterAlias>()
    const outcome = classifyCashSheet1Row(
      raw(1, {
        'Sr.No': '1',
        Date: '01-01-2026',
        'Party Name': 'kanubhai (Partner) pasethi avel',
        Income: '100',
        Expense: '',
        Contractor: 'kanubhai',
        'Site Name': 'Investment',
        Type: 'Investment',
        Ref: 'Raju',
      }),
      masters(),
      new Set(),
      unresolvedInvestors,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.kind).toBe('investment')
      if (outcome.value.kind === 'investment') {
        expect(outcome.value.partyAlias).toBe('kanubhai')
        expect(outcome.value.investorId).toBe('inv-k')
        expect(outcome.value.fundingMode).toBe('cash')
      }
    }
  })

  it('keeps normal cash rows without Loan/Investment Type', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, {
        'Sr.No': '4',
        Date: '08-01-2026',
        'Party Name': 'ABD Party',
        Income: '',
        Expense: '1',
        Contractor: '-',
        'Site Name': 'Amethi',
        Type: 'Expense',
        Ref: 'ABD',
      }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.kind).toBe('cash')
      if (outcome.value.kind === 'cash') {
        expect(outcome.value.siteId).toBe('site-1')
        expect(outcome.value.operation).toBe('expense')
      }
    }
  })
})
