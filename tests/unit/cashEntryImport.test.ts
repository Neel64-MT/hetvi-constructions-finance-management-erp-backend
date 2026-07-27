import { describe, expect, it } from 'vitest'
import {
  parsePositiveAmount,
  parseSheet1Date,
} from '../../src/services/common/import/excelCells.js'
import { mapRawToCashSheet1 } from '../../src/services/cashEntryImport/mapping.js'
import {
  checkSrNoDuplicates,
  classifyCashSheet1Row,
} from '../../src/services/cashEntryImport/validate.js'
import type { CashMasterLookupMaps } from '../../src/services/cashEntryImport/masterResolve.js'
import type { ImportRawRow } from '../../src/services/cashEntryImport/types.js'

function raw(excelRow: number, cells: Record<string, string>): ImportRawRow {
  return { excelRow, cells }
}

function masters(partial?: Partial<CashMasterLookupMaps>): CashMasterLookupMaps {
  return {
    categoriesByName: new Map(),
    subCategoriesByKey: new Map(),
    sitesByName: new Map([['site a', { id: 'site-a', name: 'Site A' }]]),
    sitesByParentChild: new Map(),
    sitesByCompositeLabel: new Map(),
    secondarySitesByMainAndName: new Map(),
    secondarySitesByMainNameAndRefName: new Map(),
    secondarySiteAliasesByName: new Map(),
    vendorsByName: new Map([['summit infra', { id: 'vendor-1', name: 'Summit Infra' }]]),
    employeesByName: new Map([['anil', { id: 'emp-1', name: 'Anil' }]]),
    siteAliasesByName: new Map(),
    vendorAliasesByName: new Map(),
    employeeAliasesByName: new Map(),
    ...partial,
  }
}

describe('cash import classify', () => {
  const baseCells = {
    'Sr.No': '1',
    Date: '01-04-2026',
    'Ch No.': 'By Cash',
    'Party Name': 'Northbridge Supplies',
    Income: '',
    Expense: '1500',
    Particular: 'Materials',
    'Details-T': 'Cement batch',
    Contractor: 'Summit Infra',
    Site: 'Site A',
    Ref: '',
    Paymentor: 'Anil',
    'CAP/OP': 'Opex',
    'Bank Type': 'Cash',
  }

  it('maps expense when Income empty', () => {
    const outcome = classifyCashSheet1Row(raw(4, baseCells), masters(), new Set())
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.operation).toBe('expense')
      expect(outcome.value.amount).toBe(1500)
      expect(outcome.value.siteId).toBe('site-a')
      expect(outcome.value.vendorId).toBe('vendor-1')
      expect(outcome.value.paymentByEmployeeId).toBe('emp-1')
      expect(outcome.value.capexOpex).toBe('opex')
    }
  })

  it('maps income when Income filled', () => {
    const outcome = classifyCashSheet1Row(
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

  it('imports Cash W/d as expense (not skipped)', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, { ...baseCells, 'Party Name': 'Cash W/d', Particular: 'Cash W/d', Expense: '5000' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.operation).toBe('expense')
      expect(outcome.value.amount).toBe(5000)
    }
  })

  it('accepts Site Name header alias via mapping', () => {
    const mapped = mapRawToCashSheet1(
      raw(4, { ...baseCells, Site: undefined as unknown as string, 'Site Name': 'Site A' }),
    )
    expect(mapped.siteName).toBe('Site A')
  })

  it('accepts Balance Details-T header alias via mapping', () => {
    const mapped = mapRawToCashSheet1(
      raw(4, { ...baseCells, 'Details-T': undefined as unknown as string, 'Balance Details-T': 'Cement batch' }),
    )
    expect(mapped.detailsT).toBe('Cement batch')
  })

  it('allows unknown site at classify time (worker pauses for mapping)', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, { ...baseCells, Site: 'Unknown Site' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.siteId).toBeUndefined()
    }
  })

  it('resolves main site and secondary site from Site Name and Ref columns', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, {
        ...baseCells,
        Site: 'Meerut',
        Ref: 'Office',
      }),
      masters({
        sitesByName: new Map([['meerut', { id: 'site-meerut', name: 'Meerut' }]]),
        secondarySitesByMainNameAndRefName: new Map([['meerut::office', 'sec-meerut-office']]),
      }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.siteId).toBe('site-meerut')
      expect(outcome.value.refSiteId).toBe('sec-meerut-office')
    }
  })

  it('uses main site only when Ref matches Site Name', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, {
        ...baseCells,
        Site: 'Hiteshbhai',
        Ref: 'Hiteshbhai',
      }),
      masters({
        sitesByName: new Map([['hiteshbhai', { id: 'site-hitesh', name: 'Hiteshbhai' }]]),
      }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.siteId).toBe('site-hitesh')
      expect(outcome.value.refSiteId).toBeUndefined()
    }
  })

  it('allows empty site/vendor/paymentor', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, { ...baseCells, Site: '', Contractor: '', Paymentor: '' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.siteId).toBeUndefined()
      expect(outcome.value.vendorId).toBeUndefined()
      expect(outcome.value.paymentByEmployeeId).toBeUndefined()
    }
  })

  it('leaves category empty for unknown Particular', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, { ...baseCells, Particular: 'Unknown Category' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.categoryId).toBeUndefined()
      expect(outcome.value.subCategoryId).toBeUndefined()
    }
  })

  it('skips in-file duplicates', () => {
    const keys = new Set<string>()
    const first = classifyCashSheet1Row(raw(4, baseCells), masters(), keys)
    const second = classifyCashSheet1Row(
      raw(5, { ...baseCells, 'Sr.No': '2' }),
      masters(),
      keys,
    )
    expect(first.kind).toBe('ok')
    expect(second.kind).toBe('skip')
  })
})

describe('cash Sr.No uniqueness', () => {
  it('detects duplicate Sr.No', () => {
    const rows = [
      mapRawToCashSheet1(raw(4, { 'Sr.No': '10', Date: '01-01-2026', 'Party Name': 'A' })),
      mapRawToCashSheet1(raw(5, { 'Sr.No': '10', Date: '02-01-2026', 'Party Name': 'B' })),
    ]
    expect(checkSrNoDuplicates(rows)).toMatch(/Duplicate Sr\.No/)
  })
})

describe('shared excel parsers', () => {
  it('parses dates and amounts', () => {
    expect(parseSheet1Date('15-03-2026')).toBe('2026-03-15')
    expect(parsePositiveAmount('1,250.50')).toBe(1250.5)
  })
})
