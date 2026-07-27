import { describe, expect, it } from 'vitest'
import { siteResolutionAlias } from '../../src/services/common/import/siteComposite.js'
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
      ['site a', { id: 'site-a', name: 'Site A' }],
    ]),
    sitesByParentChild: new Map(),
    sitesByCompositeLabel: new Map(),
    secondarySitesByMainAndName: new Map([['site-meerut::office', 'sec-meerut-office']]),
    secondarySitesByMainNameAndRefName: new Map([['meerut::office', 'sec-meerut-office']]),
    secondarySiteAliasesByName: new Map(),
    vendorsByName: new Map(),
    employeesByName: new Map(),
    siteAliasesByName: new Map(),
    vendorAliasesByName: new Map(),
    employeeAliasesByName: new Map(),
    ...partial,
  }
}

describe('resolveCashEntrySites', () => {
  it('resolves main site and secondary site separately', () => {
    expect(resolveCashEntrySites(siteMaps(), 'Meerut', 'Office')).toEqual({
      siteId: 'site-meerut',
      refSiteId: 'sec-meerut-office',
    })
  })

  it('uses main site only when Ref matches Site Name', () => {
    expect(resolveCashEntrySites(siteMaps({
      sitesByName: new Map([['hiteshbhai', { id: 'site-hitesh', name: 'Hiteshbhai' }]]),
    }), 'Hiteshbhai', 'Hiteshbhai')).toEqual({
      siteId: 'site-hitesh',
      refSiteId: undefined,
    })
  })

  it('resolves alias for secondary site composite label', () => {
    const maps = siteMaps({
      secondarySiteAliasesByName: new Map([
        [siteResolutionAlias('Meerut', 'Office').toLowerCase(), 'sec-alias'],
      ]),
    })
    expect(resolveCashEntrySites(maps, 'Meerut', 'Office')).toEqual({
      siteId: 'site-meerut',
      refSiteId: 'sec-alias',
    })
  })
})

describe('resolveSiteId', () => {
  it('resolves top-level site by name', () => {
    expect(resolveSiteId(siteMaps(), 'Meerut')).toBe('site-meerut')
  })
})
