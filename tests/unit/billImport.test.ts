import { describe, expect, it } from 'vitest'
import {
  buildPartyBillNoDateIndex,
  mapRawToBillRegister,
  resolveImportBillNumber,
} from '../../src/services/billImport/mapping.js'
import {
  buildBillImportPartyBillNoIndex,
  checkFileDuplicateBillKeys,
  classifyBillRegisterRow,
} from '../../src/services/billImport/validate.js'
import { parseSheet1Date } from '../../src/services/common/import/excelCells.js'
import type { VendorLookupMaps } from '../../src/services/billImport/agencyResolve.js'
import type { SiteLookupMaps } from '../../src/services/billImport/siteResolve.js'
import type { ImportRawRow } from '../../src/services/billImport/types.js'

function raw(excelRow: number, cells: Record<string, string>): ImportRawRow {
  return { excelRow, cells }
}

function vendorMaps(partial?: Partial<VendorLookupMaps>): VendorLookupMaps {
  return {
    vendorsByName: new Map([['abd', { id: 'vendor-abd', name: 'ABD' }]]),
    agenciesByName: new Map(),
    aliasToVendorId: {},
    ...partial,
  }
}

function siteMaps(partial?: Partial<SiteLookupMaps>): SiteLookupMaps {
  const sitesByName = new Map([['rajkot', { id: 'site-rajkot', name: 'Rajkot' }]])
  const sitesById = new Map([['site-rajkot', { id: 'site-rajkot', name: 'Rajkot' }]])
  return {
    sitesByName,
    sitesById,
    aliasToSiteId: {},
    ...partial,
  }
}

function classify(
  cells: Record<string, string>,
  opts: {
    vendors?: VendorLookupMaps
    sites?: SiteLookupMaps
    unresolvedVendors?: Map<string, { alias: string; rowCount: number; sampleRows: number[] }>
    unresolvedSites?: Map<string, { alias: string; rowCount: number; sampleRows: number[] }>
    index?: Map<string, Set<string>>
    existing?: Set<string>
    excelRow?: number
  } = {},
) {
  return classifyBillRegisterRow({
    raw: raw(opts.excelRow ?? 5, cells),
    vendorMaps: opts.vendors ?? vendorMaps(),
    siteMaps: opts.sites ?? siteMaps(),
    existingBillNumbers: opts.existing ?? new Set(),
    unresolvedVendors: opts.unresolvedVendors ?? new Map(),
    unresolvedSites: opts.unresolvedSites ?? new Map(),
    partyBillNoIndex: opts.index ?? new Map(),
  })
}

const emptyIndex = new Map<string, Set<string>>()

describe('bill import mapping', () => {
  it('builds composite bill number Party-BillNo', () => {
    const mapped = mapRawToBillRegister(raw(5, { party: 'ABD', billNo: '4', total: '1180' }))
    expect(mapped.billNumber).toBe('ABD-4')
  })

  it('does not double-prefix when bill no already includes party', () => {
    const mapped = mapRawToBillRegister(raw(5, { party: 'ABD', billNo: 'ABD-4', total: '1180' }))
    expect(mapped.billNumber).toBe('ABD-4')
  })

  it('appends date when same party and bill no appear on different dates', () => {
    const rows = [
      { partyName: 'ABD', billNoRaw: '4', dateRaw: '01-04-2026' },
      { partyName: 'ABD', billNoRaw: '4', dateRaw: '08-04-2026' },
    ]
    const index = buildPartyBillNoDateIndex(rows, parseSheet1Date)
    expect(resolveImportBillNumber('ABD', '4', '2026-04-01', index)).toBe('ABD-4-2026-04-01')
    expect(resolveImportBillNumber('ABD', '4', '2026-04-08', index)).toBe('ABD-4-2026-04-08')
  })
})

describe('bill import validate', () => {
  const baseCells = {
    date: '01-04-2026',
    party: 'ABD',
    site: 'Rajkot',
    billNo: '4',
    total: '1180',
    commissionPercent: '5',
    paid: '',
    received: '',
  }

  it('classifies valid row with commission on total and resolved site', () => {
    const outcome = classify(baseCells)
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.vendorId).toBe('vendor-abd')
      expect(outcome.value.siteId).toBe('site-rajkot')
      expect(outcome.value.siteName).toBe('Rajkot')
      expect(outcome.value.billNumber).toBe('ABD-4')
      expect(outcome.value.netAmount).toBe(1000)
      expect(outcome.value.math.totalAmount).toBe(1180)
      expect(outcome.value.math.commissionAmount).toBe(59)
      expect(outcome.value.math.initialDueAmount).toBe(1121)
    }
  })

  it('flags unknown party for mapping', () => {
    const unresolvedVendors = new Map()
    const outcome = classify(
      { ...baseCells, party: 'UnknownCo' },
      { unresolvedVendors },
    )
    expect(outcome.kind).toBe('needsMasters')
    expect(unresolvedVendors.size).toBe(1)
  })

  it('flags unknown site for mapping', () => {
    const unresolvedSites = new Map()
    const outcome = classify(
      { ...baseCells, site: 'UnknownSite' },
      { unresolvedSites },
    )
    expect(outcome.kind).toBe('needsMasters')
    expect(unresolvedSites.size).toBe(1)
  })

  it('requires site', () => {
    const outcome = classify({ ...baseCells, site: '' })
    expect(outcome.kind).toBe('fail')
    if (outcome.kind === 'fail') expect(outcome.field).toBe('site')
  })

  it('rejects duplicate party bill no on the same date', () => {
    const rows = [
      { partyName: 'ABD', billNoRaw: '4', dateRaw: '01-04-2026', excelRow: 5 },
      { partyName: 'ABD', billNoRaw: '4', dateRaw: '01-04-2026', excelRow: 8 },
    ]
    expect(checkFileDuplicateBillKeys(rows)).toMatch(/Duplicate Bill No/)
  })

  it('allows same party bill no on different dates', () => {
    const rows = [
      { partyName: 'ABD', billNoRaw: '4', dateRaw: '01-04-2026', excelRow: 6 },
      { partyName: 'ABD', billNoRaw: '4', dateRaw: '08-04-2026', excelRow: 8 },
    ]
    expect(checkFileDuplicateBillKeys(rows)).toBeNull()
    const index = buildBillImportPartyBillNoIndex(rows)
    const first = classify({ ...baseCells, date: '01-04-2026' }, { index, excelRow: 6 })
    const second = classify({ ...baseCells, date: '08-04-2026' }, { index, excelRow: 8 })
    expect(first.kind).toBe('ok')
    expect(second.kind).toBe('ok')
    if (first.kind === 'ok' && second.kind === 'ok') {
      expect(first.value.billNumber).toBe('ABD-4-2026-04-01')
      expect(second.value.billNumber).toBe('ABD-4-2026-04-08')
    }
  })

  it('parses received settlement and leaves paid separate', () => {
    const outcome = classify({ ...baseCells, received: '500', receiveDate: '02-04-2026' })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.receivedAmount).toBe(500)
      expect(outcome.value.receiveDate).toBe('2026-04-02')
    }
  })
})
