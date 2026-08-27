import { describe, expect, it } from 'vitest'
import {
  parsePositiveAmount,
  parseSheet1Date,
  isNonSitePlaceholderName,
} from '../../src/services/common/import/excelCells.js'
import { mapRawToCashSheet1 } from '../../src/services/cashEntryImport/mapping.js'
import {
  checkSrNoDuplicates,
  classifyCashSheet1Row,
} from '../../src/services/cashEntryImport/validate.js'
import {
  resolveCashEntrySites,
  type CashMasterLookupMaps,
} from '../../src/services/cashEntryImport/masterResolve.js'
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
    secondarySitesByNameOnly: new Map(),
    vendorsByName: new Map([['summit infra', { id: 'vendor-1', name: 'Summit Infra' }]]),
    agenciesByName: new Map(),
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

  it('resolves site from Site Name only; Ref maps to employee not secondary site', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, {
        ...baseCells,
        Site: 'Meerut',
        Ref: 'Hiteshbhai',
        Paymentor: '',
      }),
      masters({
        sitesByName: new Map([['meerut', { id: 'site-meerut', name: 'Meerut' }]]),
        employeesByName: new Map([['hiteshbhai', { id: 'emp-hitesh', name: 'Hiteshbhai' }]]),
        secondarySitesByMainNameAndRefName: new Map([['meerut::hiteshbhai', 'sec-should-not-use']]),
      }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.siteId).toBe('site-meerut')
      expect(outcome.value.refSiteId).toBeUndefined()
      expect(outcome.value.paymentByEmployeeId).toBe('emp-hitesh')
    }
  })

  it('keeps hyphenated Site Name whole (Amethi-2) and does not invent reference site 2', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, {
        ...baseCells,
        Site: 'Amethi-2',
        Ref: 'Hiteshbhai',
      }),
      masters({
        sitesByName: new Map([['amethi-2', { id: 'site-amethi-2', name: 'Amethi-2' }]]),
        employeesByName: new Map([['hiteshbhai', { id: 'emp-hitesh', name: 'Hiteshbhai' }]]),
      }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.siteId).toBe('site-amethi-2')
      expect(outcome.value.refSiteId).toBeUndefined()
      expect(outcome.value.paymentByEmployeeId).toBe('emp-hitesh')
    }
  })

  it('resolves Site Name against reference site when not a main site', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, {
        ...baseCells,
        Site: 'Office',
        Ref: 'Hiteshbhai',
      }),
      masters({
        secondarySitesByNameOnly: new Map([
          ['office', { id: 'sec-meerut-office', siteId: 'site-meerut' }],
        ]),
        employeesByName: new Map([['hiteshbhai', { id: 'emp-hitesh', name: 'Hiteshbhai' }]]),
      }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.siteId).toBe('site-meerut')
      expect(outcome.value.refSiteId).toBe('sec-meerut-office')
      expect(outcome.value.paymentByEmployeeId).toBe('emp-hitesh')
    }
  })

  it('ignores Investment / Loan Site Name placeholders (not real sites)', () => {
    expect(isNonSitePlaceholderName('Investment')).toBe(true)
    expect(isNonSitePlaceholderName('Loan')).toBe(true)
    expect(isNonSitePlaceholderName('Amethi-2')).toBe(false)

    const resolved = resolveCashEntrySites(masters(), 'Investment')
    expect(resolved.siteId).toBeUndefined()
    expect(resolved.refSiteId).toBeUndefined()

    const outcome = classifyCashSheet1Row(
      raw(4, { ...baseCells, Site: 'Investment', Ref: '' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.siteId).toBeUndefined()
      expect(outcome.value.refSiteId).toBeUndefined()
    }
  })

  it('prefers Paymentor over Ref when both resolve to employees', () => {
    const outcome = classifyCashSheet1Row(
      raw(4, {
        ...baseCells,
        Site: 'Hiteshbhai',
        Ref: 'Hiteshbhai',
        Paymentor: 'Tarangbhai',
      }),
      masters({
        sitesByName: new Map([['hiteshbhai', { id: 'site-hitesh', name: 'Hiteshbhai' }]]),
        employeesByName: new Map([
          ['hiteshbhai', { id: 'emp-hitesh', name: 'Hiteshbhai' }],
          ['tarangbhai', { id: 'emp-tarang', name: 'Tarangbhai' }],
        ]),
      }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.siteId).toBe('site-hitesh')
      expect(outcome.value.refSiteId).toBeUndefined()
      expect(outcome.value.paymentByEmployeeId).toBe('emp-tarang')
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
      expect(outcome.value.subCategoryIds).toBeUndefined()
    }
  })

  it('resolves multiple comma-separated Details-T sub categories', () => {
    const maps = masters({
      categoriesByName: new Map([['materials', { id: 'cat-1', name: 'Materials' }]]),
      subCategoriesByKey: new Map([
        ['cat-1::repairing', { id: 'sub-r', categoryId: 'cat-1', name: 'Repairing' }],
        ['cat-1::jointing', { id: 'sub-j', categoryId: 'cat-1', name: 'Jointing' }],
      ]),
    })
    const outcome = classifyCashSheet1Row(
      raw(4, {
        ...baseCells,
        Particular: 'Materials',
        'Details-T': 'Repairing, Jointing',
      }),
      maps,
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.categoryId).toBe('cat-1')
      expect(outcome.value.subCategoryIds).toEqual(['sub-r', 'sub-j'])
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
