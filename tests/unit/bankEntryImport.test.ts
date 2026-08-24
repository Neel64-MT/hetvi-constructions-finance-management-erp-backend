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
import type { ImportRawRow, UnresolvedVendorAlias } from '../../src/services/bankEntryImport/types.js'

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
    ]),
    aliasesByName: new Map([['legacy-kotak', 'bank-kotak']]),
    vendorMaps: emptyVendorMaps(),
    sitesByName: new Map(),
    secondarySitesByName: new Map(),
    secondarySitesById: new Map(),
    activeLoans: [],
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
    if (outcome.kind === 'ok' && outcome.value.kind === 'bank') {
      expect(outcome.value.categoryId).toBe('cat-1')
      expect(outcome.value.subCategoryId).toBe('sub-1')
    }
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
  it('uses Commission rather than Miscellaneous for bill commission', async () => {
    const src = await import('../../src/services/dashboard/dashboardReports.service.js')
    expect(src.PNL_COMMISSION_NAME).toBe('Commission')
    expect(src.PNL_MISCELLANEOUS_NAME).toBe('Miscellaneous')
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
