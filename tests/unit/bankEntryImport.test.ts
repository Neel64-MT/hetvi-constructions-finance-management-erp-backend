import { describe, expect, it } from 'vitest'
import { mapRawToSheet1 } from '../../src/services/bankEntryImport/mapping.js'
import {
  checkSrNoDuplicates,
  classifySheet1Row,
  type MasterLookupMaps,
} from '../../src/services/bankEntryImport/validate.js'
import {
  isCashWithdrawalRow,
  normalizeCapexOpex,
  parsePositiveAmount,
  parseSheet1Date,
} from '../../src/services/bankEntryImport/sheet1Helpers.js'
import type { ImportRawRow } from '../../src/services/bankEntryImport/types.js'

function raw(excelRow: number, cells: Record<string, string>): ImportRawRow {
  return { excelRow, cells }
}

function masters(partial?: Partial<MasterLookupMaps>): MasterLookupMaps {
  return {
    categoriesByName: new Map(),
    subCategoriesByKey: new Map(),
    banksByName: new Map([
      ['hdfc-1', { id: 'bank-hdfc', name: 'HDFC-1', status: 'active' }],
      ['kotak-1', { id: 'bank-kotak', name: 'Kotak-1', status: 'active' }],
    ]),
    aliasesByName: new Map([['legacy-kotak', 'bank-kotak']]),
    ...partial,
  }
}

describe('parseSheet1Date', () => {
  it('parses DD-MM-YYYY and DD/MM/YYYY', () => {
    expect(parseSheet1Date('15-03-2026')).toBe('2026-03-15')
    expect(parseSheet1Date('15/03/2026')).toBe('2026-03-15')
  })

  it('parses D-M-YY and D/M/YY', () => {
    expect(parseSheet1Date('5-3-26')).toBe('2026-03-05')
    expect(parseSheet1Date('5/3/26')).toBe('2026-03-05')
  })

  it('accepts ISO YYYY-MM-DD', () => {
    expect(parseSheet1Date('2026-07-24')).toBe('2026-07-24')
  })
})

describe('parsePositiveAmount / capex / cash', () => {
  it('parses positive amounts only', () => {
    expect(parsePositiveAmount('1,250.50')).toBe(1250.5)
    expect(parsePositiveAmount('0')).toBeNull()
    expect(parsePositiveAmount('-10')).toBeNull()
  })

  it('normalizes CAP/OP', () => {
    expect(normalizeCapexOpex('Capex')).toBe('capex')
    expect(normalizeCapexOpex('OPEX')).toBe('opex')
    expect(normalizeCapexOpex('-')).toBe('other')
    expect(normalizeCapexOpex('')).toBe('other')
  })

  it('detects Cash W/d', () => {
    expect(isCashWithdrawalRow('Cash W/d', '', '')).toBe(true)
    expect(isCashWithdrawalRow('Vendor', 'Materials', '')).toBe(false)
  })
})

describe('Sheet1 classify', () => {
  const baseCells = {
    'Sr.No': '1',
    Date: '01-04-2026',
    'Ch No.': '',
    'Party Name': 'Acme Supplies',
    Income: '',
    Expense: '1500',
    Particular: '',
    'Details-T': 'Invoice pay',
    Contractor: 'X',
    'Site Name': 'Site A',
    Ref: 'Ravi',
    Paymentor: 'Admin',
    'CAP/OP': 'Opex',
    'Bank Type': 'HDFC-1',
  }

  it('maps expense when Income empty', () => {
    const outcome = classifySheet1Row(raw(4, baseCells), masters(), new Set())
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.operation).toBe('expense')
      expect(outcome.value.amount).toBe(1500)
      expect(outcome.value.bankId).toBe('bank-hdfc')
      expect(outcome.value.notes).toBe('Subtitle: Invoice pay')
      expect(outcome.value.reference).toBe('Ravi')
      expect(outcome.value.capexOpex).toBe('opex')
    }
  })

  it('maps income when Income filled', () => {
    const outcome = classifySheet1Row(
      raw(4, { ...baseCells, Income: '900', Expense: '' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.operation).toBe('income')
      expect(outcome.value.amount).toBe(900)
    }
  })

  it('fails when both Income and Expense filled', () => {
    const outcome = classifySheet1Row(
      raw(4, { ...baseCells, Income: '10', Expense: '20' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('fail')
  })

  it('fails when both empty', () => {
    const outcome = classifySheet1Row(
      raw(4, { ...baseCells, Income: '', Expense: '' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('fail')
  })

  it('skips Cash W/d rows', () => {
    const outcome = classifySheet1Row(
      raw(4, { ...baseCells, 'Party Name': 'Cash W/d' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('skip')
    if (outcome.kind === 'skip') expect(outcome.reason).toMatch(/CASH_SKIPPED/i)
  })

  it('leaves bankId unset for unknown Bank Type', () => {
    const outcome = classifySheet1Row(
      raw(4, { ...baseCells, 'Bank Type': 'Unknown-Bank' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') expect(outcome.value.bankId).toBeUndefined()
  })

  it('resolves bank via alias', () => {
    const outcome = classifySheet1Row(
      raw(4, { ...baseCells, 'Bank Type': 'legacy-kotak' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') expect(outcome.value.bankId).toBe('bank-kotak')
  })

  it('skips in-file duplicates', () => {
    const keys = new Set<string>()
    const first = classifySheet1Row(raw(4, baseCells), masters(), keys)
    const second = classifySheet1Row(raw(5, { ...baseCells, 'Sr.No': '2' }), masters(), keys)
    expect(first.kind).toBe('ok')
    expect(second.kind).toBe('skip')
  })

  it('resolves category and subcategory by name', () => {
    const maps = masters({
      categoriesByName: new Map([['materials', { id: 'cat-1', name: 'Materials' }]]),
      subCategoriesByKey: new Map([
        ['cat-1::cement', { id: 'sub-1', categoryId: 'cat-1', name: 'Cement' }],
      ]),
    })
    const outcome = classifySheet1Row(
      raw(4, {
        ...baseCells,
        Particular: 'Materials',
        'Details-T': 'Cement',
      }),
      maps,
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.categoryId).toBe('cat-1')
      expect(outcome.value.subCategoryId).toBe('sub-1')
    }
  })
})

describe('Sr.No uniqueness', () => {
  it('detects duplicate Sr.No', () => {
    const rows = [
      mapRawToSheet1(raw(4, { 'Sr.No': '10', Date: '01-01-2026', 'Party Name': 'A' })),
      mapRawToSheet1(raw(5, { 'Sr.No': '10', Date: '02-01-2026', 'Party Name': 'B' })),
    ]
    expect(checkSrNoDuplicates(rows)).toMatch(/Duplicate Sr\.No/)
  })

  it('allows blank Sr.No', () => {
    const rows = [
      mapRawToSheet1(raw(4, { 'Sr.No': '', Date: '01-01-2026', 'Party Name': 'A' })),
      mapRawToSheet1(raw(5, { 'Sr.No': '', Date: '02-01-2026', 'Party Name': 'B' })),
    ]
    expect(checkSrNoDuplicates(rows)).toBeNull()
  })
})
