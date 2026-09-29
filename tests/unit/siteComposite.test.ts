import { describe, expect, it } from 'vitest'
import { parseSiteComposite } from '../../src/services/common/import/siteComposite.js'
import {
  resolveCashEntrySites,
  resolveSiteId,
  type CashMasterLookupMaps,
} from '../../src/services/cashEntryImport/masterResolve.js'

function siteMaps(partial?: Partial<CashMasterLookupMaps>): CashMasterLookupMaps {
  return {
    categoriesByName: new Map(),
    subCategoriesByKey: new Map(),
    sitesByName: new Map([
      ['meerut', { id: 'site-meerut', name: 'Meerut' }],
      ['amethi-2', { id: 'site-amethi-2', name: 'Amethi-2' }],
      ['site a', { id: 'site-a', name: 'Site A' }],
    ]),
    sitesByParentChild: new Map(),
    sitesByCompositeLabel: new Map(),
    secondarySitesByMainAndName: new Map([['site-meerut::office', 'sec-meerut-office']]),
    secondarySitesByMainNameAndRefName: new Map([['meerut::office', 'sec-meerut-office']]),
    secondarySiteAliasesByName: new Map(),
    secondarySitesByNameOnly: new Map([
      ['office', { id: 'sec-meerut-office', siteId: 'site-meerut' }],
    ]),
    vendorsByName: new Map(),
    agenciesByName: new Map(),
    employeesByName: new Map(),
    investorsByName: new Map(),
    siteAliasesByName: new Map(),
    vendorAliasesByName: new Map(),
    employeeAliasesByName: new Map(),
    ...partial,
  }
}

describe('parseSiteComposite', () => {
  it('does not split hyphenated site names like Amethi-2', () => {
    expect(parseSiteComposite('Amethi-2')).toBeNull()
    expect(parseSiteComposite('HW-Office')).toBeNull()
  })

  it('does not treat numeric suffix with spaces as reference site', () => {
    expect(parseSiteComposite('Amethi - 2')).toBeNull()
  })

  it('still parses spaced label composites', () => {
    expect(parseSiteComposite('Meerut - Office')).toEqual({
      parent: 'Meerut',
      child: 'Office',
    })
  })
})

describe('resolveCashEntrySites', () => {
  it('resolves whole Site Name against Site master (Amethi-2 stays one name)', () => {
    expect(resolveCashEntrySites(siteMaps(), 'Amethi-2')).toEqual({
      siteId: 'site-amethi-2',
      refSiteId: undefined,
    })
  })

  it('resolves main site from Site Name', () => {
    expect(resolveCashEntrySites(siteMaps(), 'Meerut')).toEqual({
      siteId: 'site-meerut',
      refSiteId: undefined,
    })
  })

  it('does not split Site Name composites into reference site', () => {
    expect(resolveCashEntrySites(siteMaps(), 'Meerut - Office')).toEqual({})
  })

  it('resolves unique reference site name from Site Name column', () => {
    expect(resolveCashEntrySites(siteMaps(), 'Office')).toEqual({
      siteId: 'site-meerut',
      refSiteId: 'sec-meerut-office',
    })
  })
})

describe('resolveSiteId', () => {
  it('resolves top-level site by name', () => {
    expect(resolveSiteId(siteMaps(), 'Meerut')).toBe('site-meerut')
  })
})
