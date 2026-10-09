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
import type { ImportRawRow, UnresolvedVendorAlias, UnresolvedCategoryAlias, UnresolvedSubCategoryAlias, UnresolvedInvestorAlias } from '../../src/services/bankEntryImport/types.js'
import { resolveExpenseCategoryIds, splitDetailsSubAliases } from '../../src/services/bankEntryImport/categoryResolve.js'
import { applyPayment } from '../../src/services/investment/computeInvestment.js'

function raw(excelRow: number, cells: Record<string, string>): ImportRawRow {
  return { excelRow, cells }
}

function emptyVendorMaps() {
  return {
    vendorsByName: new Map<string, { id: string; name: string }>(),
    agenciesByName: new Map<string, { id: string; name: string }>(),
    aliasToVendorId: {} as Record<string, string>,
  }
}

function masters(partial?: Partial<MasterLookupMaps>): MasterLookupMaps {
  return {
    categoriesByName: new Map(),
    subCategoriesByKey: new Map(),
    banksByName: new Map([
      ['hdfc-1', { id: 'bank-hdfc', name: 'HDFC-1', status: 'active' }],
      ['kotak-1', { id: 'bank-kotak', name: 'Kotak-1', status: 'active' }],
      ['cash', { id: 'bank-cash', name: 'Cash', status: 'active' }],
    ]),
    aliasesByName: new Map([['legacy-kotak', 'bank-kotak']]),
    vendorMaps: emptyVendorMaps(),
    sitesByName: new Map(),
    secondarySitesByName: new Map(),
    secondarySitesById: new Map(),
    activeLoans: [],
    investorsByName: new Map(),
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
    Type: 'Site',
    Ref: 'Ravi',
    Paymentor: 'Admin',
    'CAP/OP': 'Opex',
    'Bank Type': 'HDFC-1',
  }

  it('maps expense when Income empty', () => {
    const outcome = classifySheet1Row(raw(4, baseCells), masters(), new Set())
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.kind).toBe('bank')
      if (outcome.value.kind === 'bank') {
        expect(outcome.value.operation).toBe('expense')
        expect(outcome.value.amount).toBe(1500)
        expect(outcome.value.bankId).toBe('bank-hdfc')
        expect(outcome.value.notes).toBe('Subtitle: Invoice pay')
        expect(outcome.value.reference).toBe('Ravi')
        expect(outcome.value.capexOpex).toBe('opex')
      }
    }
  })

  it('assigns siteId from Excel Site Name only when Type is Site', () => {
    const siteMasters = masters({
      sitesByName: new Map([['site a', { id: 'site-main-1', name: 'Site A' }]]),
      secondarySitesByName: new Map([
        ['camp north', { id: 'ss-1', siteId: 'site-main-2', mainSiteName: 'Meerut' }],
      ]),
    })

    const viaMain = classifySheet1Row(raw(4, baseCells), siteMasters, new Set())
    expect(viaMain.kind).toBe('ok')
    if (viaMain.kind === 'ok' && viaMain.value.kind === 'bank') {
      expect(viaMain.value.siteId).toBe('site-main-1')
    }

    const viaSecondary = classifySheet1Row(
      raw(4, { ...baseCells, 'Site Name': 'Camp North', 'Sr.No': '2' }),
      siteMasters,
      new Set(),
    )
    expect(viaSecondary.kind).toBe('ok')
    if (viaSecondary.kind === 'ok' && viaSecondary.value.kind === 'bank') {
      expect(viaSecondary.value.siteId).toBe('site-main-2')
    }

    const entryType = classifySheet1Row(
      raw(4, { ...baseCells, Type: 'Entry', 'Sr.No': '3' }),
      siteMasters,
      new Set(),
    )
    expect(entryType.kind).toBe('ok')
    if (entryType.kind === 'ok' && entryType.value.kind === 'bank') {
      expect(entryType.value.siteId).toBeUndefined()
    }

    const investorType = classifySheet1Row(
      raw(4, { ...baseCells, Type: 'Investor', 'Sr.No': '4' }),
      siteMasters,
      new Set(),
    )
    expect(investorType.kind).toBe('ok')
    if (investorType.kind === 'ok' && investorType.value.kind === 'bank') {
      expect(investorType.value.siteId).toBeUndefined()
    }
  })

  it('Secondary Type still resolves secondary site from Site Name', () => {
    const outcome = classifySheet1Row(
      raw(4, {
        ...baseCells,
        Type: 'Secondary',
        'Site Name': 'Camp North',
        'Party Name': 'Vendor Co',
      }),
      masters({
        vendorMaps: {
          vendorsByName: new Map([['vendor co', { id: 'v-1', name: 'Vendor Co' }]]),
          agenciesByName: new Map(),
          aliasToVendorId: {},
        },
        secondarySitesByName: new Map([
          ['camp north', { id: 'ss-1', siteId: 'site-main-2', mainSiteName: 'Meerut' }],
        ]),
      }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'secondary') {
      expect(outcome.value.secondarySiteId).toBe('ss-1')
      expect(outcome.value.siteId).toBe('site-main-2')
      expect(outcome.value.mainSiteName).toBe('Meerut')
    }
  })

  it('maps income when Income filled', () => {
    const outcome = classifySheet1Row(
      raw(4, { ...baseCells, Income: '900', Expense: '' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.operation).toBe('income')
      expect(outcome.value.amount).toBe(900)
    }
  })

  it('treats 0 as empty so XOR still works', () => {
    const outcome = classifySheet1Row(
      raw(4, { ...baseCells, Income: '0', Expense: '1500' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.operation).toBe('expense')
      expect(outcome.value.amount).toBe(1500)
    }
  })

  it('treats dash as empty on the unused Income/Expense side', () => {
    const incomeDash = classifySheet1Row(
      raw(4, { ...baseCells, Income: '-', Expense: '1500' }),
      masters(),
      new Set(),
    )
    expect(incomeDash.kind).toBe('ok')
    if (incomeDash.kind === 'ok' && incomeDash.value.kind === 'bank') {
      expect(incomeDash.value.operation).toBe('expense')
      expect(incomeDash.value.amount).toBe(1500)
    }

    const expenseDash = classifySheet1Row(
      raw(5, { ...baseCells, 'Sr.No': '2', Income: '900', Expense: '-' }),
      masters(),
      new Set(),
    )
    expect(expenseDash.kind).toBe('ok')
    if (expenseDash.kind === 'ok' && expenseDash.value.kind === 'bank') {
      expect(expenseDash.value.operation).toBe('income')
      expect(expenseDash.value.amount).toBe(900)
    }
  })

  it('fails when both Income and Expense filled with non-zero', () => {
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

  it('ignores Opening rows without logging them as skips', () => {
    const outcome = classifySheet1Row(
      raw(4, { ...baseCells, Date: '', 'Party Name': 'Opening', Type: '' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ignore')
  })

  it('skips Cash W/d rows unless Type is TRF', () => {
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

  it('imports repeated rows with the same Date+Party+Amount+Bank as separate entries', () => {
    const keys = new Set<string>()
    const first = classifySheet1Row(raw(4, baseCells), masters(), keys)
    const second = classifySheet1Row(raw(5, { ...baseCells, 'Sr.No': '2' }), masters(), keys)
    expect(first.kind).toBe('ok')
    expect(second.kind).toBe('ok')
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
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.categoryId).toBe('cat-1')
      expect(outcome.value.subCategoryIds).toEqual(['sub-1'])
    }
  })

  it('splits comma-separated Details-T into multiple sub categories', () => {
    const maps = masters({
      categoriesByName: new Map([['materials', { id: 'cat-1', name: 'Materials' }]]),
      subCategoriesByKey: new Map([
        ['cat-1::repairing', { id: 'sub-r', categoryId: 'cat-1', name: 'Repairing' }],
        ['cat-1::jointing', { id: 'sub-j', categoryId: 'cat-1', name: 'Jointing' }],
      ]),
    })
    const outcome = classifySheet1Row(
      raw(4, {
        ...baseCells,
        Particular: 'Materials',
        'Details-T': 'Repairing, Jointing',
      }),
      maps,
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.categoryId).toBe('cat-1')
      expect(outcome.value.subCategoryIds).toEqual(['sub-r', 'sub-j'])
    }
  })

  it('collects each comma-separated Details-T token as unresolved', () => {
    const unresolvedCategories = new Map<string, UnresolvedCategoryAlias>()
    const unresolvedSubCategories = new Map<string, UnresolvedSubCategoryAlias>()
    const maps = masters({
      categoriesByName: new Map([['materials', { id: 'cat-1', name: 'Materials' }]]),
    })
    classifySheet1Row(
      raw(4, {
        ...baseCells,
        Particular: 'Materials',
        'Details-T': 'Repairing, Jointing',
      }),
      maps,
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      unresolvedCategories,
      unresolvedSubCategories,
    )
    expect(unresolvedSubCategories.has('materials::repairing')).toBe(true)
    expect(unresolvedSubCategories.has('materials::jointing')).toBe(true)
  })

  it('allows blank Details-T with category-only expense', () => {
    const unresolvedCategories = new Map<string, UnresolvedCategoryAlias>()
    const unresolvedSubCategories = new Map<string, UnresolvedSubCategoryAlias>()
    const maps = masters({
      categoriesByName: new Map([['materials', { id: 'cat-1', name: 'Materials' }]]),
    })
    const outcome = classifySheet1Row(
      raw(4, {
        ...baseCells,
        Particular: 'Materials',
        'Details-T': '-',
      }),
      maps,
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      unresolvedCategories,
      unresolvedSubCategories,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.categoryId).toBe('cat-1')
      expect(outcome.value.subCategoryIds).toBeUndefined()
    }
    expect(unresolvedSubCategories.size).toBe(0)
  })

  it('collects unresolved expense category and sub category for mapping pause', () => {
    const unresolvedCategories = new Map<string, UnresolvedCategoryAlias>()
    const unresolvedSubCategories = new Map<string, UnresolvedSubCategoryAlias>()
    const outcome = classifySheet1Row(
      raw(4, {
        ...baseCells,
        Particular: 'Office Expense',
        'Details-T': 'Electricity',
      }),
      masters(),
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      unresolvedCategories,
      unresolvedSubCategories,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.categoryId).toBeUndefined()
      expect(outcome.value.subCategoryIds).toBeUndefined()
    }
    expect(unresolvedCategories.has('office expense')).toBe(true)
    expect(unresolvedSubCategories.has('office expense::electricity')).toBe(true)
  })

  it('deduplicates repeated missing category values across rows', () => {
    const unresolvedCategories = new Map<string, UnresolvedCategoryAlias>()
    const unresolvedSubCategories = new Map<string, UnresolvedSubCategoryAlias>()
    const cells = {
      ...baseCells,
      Particular: 'Office Expense',
      'Details-T': 'Electricity',
    }
    classifySheet1Row(
      raw(4, cells),
      masters(),
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      unresolvedCategories,
      unresolvedSubCategories,
    )
    classifySheet1Row(
      raw(5, { ...cells, 'Sr.No': '2', Expense: '5000' }),
      masters(),
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      unresolvedCategories,
      unresolvedSubCategories,
    )
    expect(unresolvedCategories.get('office expense')?.rowCount).toBe(2)
  })

  it('applies stored category aliases when classifying expense rows', () => {
    const unresolvedCategories = new Map<string, UnresolvedCategoryAlias>()
    const unresolvedSubCategories = new Map<string, UnresolvedSubCategoryAlias>()
    const maps = masters({
      categoriesByName: new Map(),
      subCategoriesByKey: new Map([
        ['cat-2::electricity', { id: 'sub-2', categoryId: 'cat-2', name: 'Electricity' }],
      ]),
    })
    const outcome = classifySheet1Row(
      raw(4, {
        ...baseCells,
        Particular: 'Office Expense',
        'Details-T': 'Electricity',
      }),
      maps,
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      unresolvedCategories,
      unresolvedSubCategories,
      { 'office expense': 'cat-2' },
      {},
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.categoryId).toBe('cat-2')
      expect(outcome.value.subCategoryIds).toEqual(['sub-2'])
    }
    expect(unresolvedCategories.size).toBe(0)
    expect(unresolvedSubCategories.size).toBe(0)
  })

  it('does not require category mapping for income rows', () => {
    const unresolvedCategories = new Map<string, UnresolvedCategoryAlias>()
    const unresolvedSubCategories = new Map<string, UnresolvedSubCategoryAlias>()
    const outcome = classifySheet1Row(
      raw(4, {
        ...baseCells,
        Income: '1500',
        Expense: '',
        Particular: 'Office Expense',
        'Details-T': 'Electricity',
      }),
      masters(),
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      unresolvedCategories,
      unresolvedSubCategories,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.operation).toBe('income')
    }
    expect(unresolvedCategories.size).toBe(0)
    expect(unresolvedSubCategories.size).toBe(0)
  })

  it('resolveExpenseCategoryIds respects sub category alias pair', () => {
    const resolved = resolveExpenseCategoryIds(
      'Office Expense',
      'Electricity',
      {
        categoriesByName: new Map(),
        subCategoriesByKey: new Map(),
      },
      {},
      {
        'office expense::electricity': { categoryId: 'cat-9', subCategoryId: 'sub-9' },
      },
    )
    expect(resolved.categoryId).toBe('cat-9')
    expect(resolved.subCategoryIds).toEqual(['sub-9'])
    expect(resolved.unresolvedDetailAliases).toEqual([])
  })

  it('splitDetailsSubAliases trims, drops blanks/dashes, and dedupes', () => {
    expect(splitDetailsSubAliases('Repairing, Jointing')).toEqual(['Repairing', 'Jointing'])
    expect(splitDetailsSubAliases(' Repairing ,  , Jointing , - ')).toEqual(['Repairing', 'Jointing'])
    expect(splitDetailsSubAliases('Repairing, repairing, Jointing')).toEqual(['Repairing', 'Jointing'])
    expect(splitDetailsSubAliases('-')).toEqual([])
    expect(splitDetailsSubAliases('')).toEqual([])
  })

  it('resolveExpenseCategoryIds resolves multiple comma-separated Details-T values', () => {
    const resolved = resolveExpenseCategoryIds(
      'Materials',
      'Repairing, Jointing',
      {
        categoriesByName: new Map([['materials', { id: 'cat-1', name: 'Materials' }]]),
        subCategoriesByKey: new Map([
          ['cat-1::repairing', { id: 'sub-r', categoryId: 'cat-1', name: 'Repairing' }],
          ['cat-1::jointing', { id: 'sub-j', categoryId: 'cat-1', name: 'Jointing' }],
        ]),
      },
      {},
      {},
    )
    expect(resolved.categoryId).toBe('cat-1')
    expect(resolved.subCategoryIds).toEqual(['sub-r', 'sub-j'])
    expect(resolved.unresolvedDetailAliases).toEqual([])
  })

  it('pauses unmatched Party Name by collecting unresolved vendors', () => {
    const unresolvedVendors = new Map<string, UnresolvedVendorAlias>()
    const outcome = classifySheet1Row(
      raw(4, baseCells),
      masters(),
      new Set(),
      new Map(),
      unresolvedVendors,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.vendorId).toBeUndefined()
    }
    expect(unresolvedVendors.has('acme supplies')).toBe(true)
  })

  it('resolves Party Name against vendor master', () => {
    const maps = masters({
      vendorMaps: {
        vendorsByName: new Map([['acme supplies', { id: 'ven-1', name: 'Acme Supplies' }]]),
        agenciesByName: new Map(),
        aliasToVendorId: {},
      },
    })
    const unresolvedVendors = new Map<string, UnresolvedVendorAlias>()
    const outcome = classifySheet1Row(raw(4, baseCells), maps, new Set(), new Map(), unresolvedVendors)
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.vendorId).toBe('ven-1')
    }
    expect(unresolvedVendors.size).toBe(0)
  })

  it('resolves Party Name against agency master when vendor is missing', () => {
    const maps = masters({
      vendorMaps: {
        vendorsByName: new Map(),
        agenciesByName: new Map([['acme supplies', { id: 'agy-1', name: 'Acme Supplies' }]]),
        aliasToVendorId: {},
      },
    })
    const unresolvedVendors = new Map<string, UnresolvedVendorAlias>()
    const outcome = classifySheet1Row(raw(4, baseCells), maps, new Set(), new Map(), unresolvedVendors)
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.vendorId).toBeUndefined()
      expect(outcome.value.agencyId).toBe('agy-1')
    }
    expect(unresolvedVendors.size).toBe(0)
  })

  it('routes Type=Secondary to a Bill Register payload', () => {
    const maps = masters({
      vendorMaps: {
        vendorsByName: new Map([['heer construction', { id: 'ven-h', name: 'Heer Construction' }]]),
        agenciesByName: new Map(),
        aliasToVendorId: {},
      },
      secondarySitesByName: new Map([
        ['inhona', { id: 'ss-1', siteId: 'site-1', mainSiteName: 'Main Camp' }],
      ]),
    })
    const outcome = classifySheet1Row(
      raw(10, {
        ...baseCells,
        'Party Name': 'Heer Construction',
        Expense: '25000',
        Type: 'Secondary',
        'Site Name': 'Inhona',
        Particular: 'Sub Work',
      }),
      maps,
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'secondary') {
      expect(outcome.value.amount).toBe(25000)
      expect(outcome.value.vendorId).toBe('ven-h')
      expect(outcome.value.mainSiteName).toBe('Main Camp')
      expect(outcome.value.secondarySiteId).toBe('ss-1')
      expect(outcome.value.siteId).toBe('site-1')
    }
  })

  it('fails Secondary rows that are income', () => {
    const outcome = classifySheet1Row(
      raw(10, { ...baseCells, Income: '100', Expense: '', Type: 'Secondary' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('fail')
  })

  it('routes Type=TRF income to cash-to-bank and does not require vendor', () => {
    const unresolvedVendors = new Map<string, UnresolvedVendorAlias>()
    const outcome = classifySheet1Row(
      raw(12, {
        ...baseCells,
        'Party Name': 'ICICI Bank (CC-230951000022)',
        Income: '30000',
        Expense: '0',
        Type: 'TRF',
        'Bank Type': 'Kotak-1',
      }),
      masters(),
      new Set(),
      new Map(),
      unresolvedVendors,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'trf') {
      expect(outcome.value.operation).toBe('income')
      expect(outcome.value.amount).toBe(30000)
      expect(outcome.value.bankId).toBe('bank-kotak')
    }
    expect(unresolvedVendors.size).toBe(0)
  })

  it('routes Type=TRF expense to bank-to-cash', () => {
    const outcome = classifySheet1Row(
      raw(12, {
        ...baseCells,
        Type: 'TRF',
        Income: '',
        Expense: '5000',
      }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'trf') {
      expect(outcome.value.operation).toBe('expense')
      expect(outcome.value.amount).toBe(5000)
    }
  })

  it('maps Type as optional — blank Type is a normal bank row', () => {
    const outcome = classifySheet1Row(raw(4, { ...baseCells, Type: '' }), masters(), new Set())
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') expect(outcome.value.kind).toBe('bank')
  })

  it('routes Type=Investment income to investment deposit (match key Site→Contractor→Party)', () => {
    const unresolvedInvestors = new Map<string, UnresolvedInvestorAlias>()
    const unresolvedBanks = new Map()
    const outcome = classifySheet1Row(
      raw(3, {
        ...baseCells,
        Type: 'Investment',
        'Site Name': '-',
        Contractor: '',
        Income: '100',
        Expense: '-',
        'Party Name': 'kanubhai (Partner) pasethi avel',
        'Bank Type': 'Cash',
      }),
      masters(),
      new Set(),
      unresolvedBanks,
      new Map(),
      new Map(),
      new Map(),
      new Map(),
      {},
      {},
      unresolvedInvestors,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'investment') {
      expect(outcome.value.operation).toBe('income')
      expect(outcome.value.amount).toBe(100)
      expect(outcome.value.isUpad).toBe(false)
      expect(outcome.value.fundingMode).toBe('bank')
      expect(outcome.value.partyAlias).toBe('kanubhai (Partner) pasethi avel')
    }
    expect(unresolvedBanks.size).toBe(0)
    expect(unresolvedInvestors.has('kanubhai (partner) pasethi avel')).toBe(true)
  })

  it('reuses investor alias map without pausing', () => {
    const unresolvedInvestors = new Map<string, UnresolvedInvestorAlias>()
    const outcome = classifySheet1Row(
      raw(4, {
        ...baseCells,
        Type: 'Investment',
        'Site Name': '',
        Contractor: '',
        Income: '120',
        Expense: '',
        'Party Name': 'kanubhai second alias',
        'Bank Type': 'Cash',
      }),
      masters(),
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      new Map(),
      new Map(),
      {},
      {},
      unresolvedInvestors,
      { 'kanubhai second alias': 'inv-1' },
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'investment') {
      expect(outcome.value.investorId).toBe('inv-1')
    }
    expect(unresolvedInvestors.size).toBe(0)
  })

  it('routes Type=Upad expense to investment payout', () => {
    const unresolvedInvestors = new Map<string, UnresolvedInvestorAlias>()
    const outcome = classifySheet1Row(
      raw(10, {
        ...baseCells,
        Type: 'Upad',
        'Site Name': '-',
        Contractor: '',
        Income: '-',
        Expense: '5',
        'Party Name': 'kanubhai',
        'Bank Type': 'Cash',
      }),
      masters({
        investorsByName: new Map([['kanubhai', { id: 'inv-1', name: 'Kanubhai' }]]),
      }),
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      new Map(),
      new Map(),
      {},
      {},
      unresolvedInvestors,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'investment') {
      expect(outcome.value.isUpad).toBe(true)
      expect(outcome.value.operation).toBe('expense')
      expect(outcome.value.investorId).toBe('inv-1')
    }
    expect(unresolvedInvestors.size).toBe(0)
  })

  it('fails UPAD when Income is filled', () => {
    const outcome = classifySheet1Row(
      raw(10, {
        ...baseCells,
        Type: 'Upad',
        Income: '5',
        Expense: '',
        'Party Name': 'kanubhai',
      }),
      masters(),
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      new Map(),
      new Map(),
      {},
      {},
      new Map(),
    )
    expect(outcome.kind).toBe('fail')
  })

  it('routes Type=Investment with real Site Name as investor match key', () => {
    const unresolvedInvestors = new Map<string, UnresolvedInvestorAlias>()
    const unresolvedVendors = new Map<string, UnresolvedVendorAlias>()
    const unresolvedBanks = new Map()
    const outcome = classifySheet1Row(
      raw(14, {
        ...baseCells,
        Type: 'Investment',
        'Site Name': 'HTC',
        Contractor: '',
        Income: '',
        Expense: '100',
        'Party Name': 'Some Investor',
        'Bank Type': 'HDFC-1',
      }),
      masters(),
      new Set(),
      unresolvedBanks,
      unresolvedVendors,
      new Map(),
      new Map(),
      new Map(),
      {},
      {},
      unresolvedInvestors,
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'investment') {
      expect(outcome.value.operation).toBe('expense')
      expect(outcome.value.amount).toBe(100)
      expect(outcome.value.partyAlias).toBe('HTC')
    }
    expect(unresolvedBanks.size).toBe(0)
    expect(unresolvedVendors.size).toBe(0)
    expect(unresolvedInvestors.has('htc')).toBe(true)
  })

  it('does not require category mapping for investment rows', () => {
    const unresolvedCategories = new Map<string, UnresolvedCategoryAlias>()
    const outcome = classifySheet1Row(
      raw(13, {
        ...baseCells,
        Type: 'Investment',
        'Site Name': 'HTC',
        Contractor: '',
        Income: '',
        Expense: '75',
        Particular: 'Office Expense',
        'Details-T': 'Electricity',
        'Party Name': 'Investor A',
        'Bank Type': 'Cash',
      }),
      masters({
        investorsByName: new Map([['htc', { id: 'inv-a', name: 'HTC' }]]),
      }),
      new Set(),
      new Map(),
      new Map(),
      new Map(),
      unresolvedCategories,
      new Map(),
      {},
      {},
      new Map(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') expect(outcome.value.kind).toBe('investment')
    expect(unresolvedCategories.size).toBe(0)
  })
})

describe('applyPayment import UPAD vs manual profit', () => {
  it('allows negative remaining when investmentAmount is zero', () => {
    const result = applyPayment(
      { investmentAmount: 0, givenAmount: 0, pendingAmount: 0, profitAmount: 0 },
      5,
    )
    expect(result.givenAmount).toBe(5)
    expect(result.pendingAmount).toBe(-5)
    expect(result.profitAmount).toBe(0)
  })

  it('still treats overflow as profit when investmentAmount is positive', () => {
    const result = applyPayment(
      { investmentAmount: 100, givenAmount: 90, pendingAmount: 10, profitAmount: 0 },
      25,
    )
    expect(result.givenAmount).toBe(100)
    expect(result.pendingAmount).toBe(0)
    expect(result.profitAmount).toBe(15)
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

describe('P&L commission line', () => {
  it('labels bill commission as Miscellaneous Expense', async () => {
    const src = await import('../../src/services/dashboard/dashboardReports.service.js')
    expect(src.PNL_COMMISSION_NAME).toBe('Miscellaneous Expense')
    expect(src.PNL_MISCELLANEOUS_NAME).toBe('Miscellaneous Expense')
    expect(src.PNL_COMMISSION_ID).toBe(src.PNL_MISCELLANEOUS_ID)
  })

  it('rolls secondary site names up to the parent main site', async () => {
    const src = await import('../../src/services/dashboard/dashboardReports.service.js')
    const mainSites = new Map([['main camp', 'site-1']])
    const secondaryToMain = src.uniqueNormNameToId([
      { name: 'Inhona', id: 'site-1' },
      { name: 'inhona-alias', id: 'site-1' },
    ])
    expect(src.resolvePnlCommissionSiteId('Inhona', mainSites, secondaryToMain)).toBe('site-1')
    expect(src.resolvePnlCommissionSiteId('Main Camp', mainSites, secondaryToMain)).toBe('site-1')
    expect(src.resolvePnlCommissionSiteId('Unknown', mainSites, secondaryToMain)).toBe(
      src.PNL_UNASSIGNED_SITE_ID,
    )
  })

  it('labels investment payouts instead of Fixed Assets on the balance sheet', async () => {
    const src = await import('../../src/services/dashboard/dashboardReports.service.js')
    expect(src.BS_INVESTMENT_PAYOUTS_TITLE).toBe('Investment Payouts')
  })
})
