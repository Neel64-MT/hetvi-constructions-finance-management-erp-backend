import { describe, expect, it } from 'vitest'
import {
  isLoanPartyMasterResolved,
  isPartyMasterResolved,
  resolveLoanPartyResolution,
  resolvePartyResolution,
  type VendorLookupMaps,
} from '../../src/services/billImport/agencyResolve.js'

function maps(partial?: Partial<VendorLookupMaps>): VendorLookupMaps {
  return {
    vendorsByName: new Map(),
    agenciesByName: new Map(),
    aliasToVendorId: {},
    ...partial,
  }
}

describe('resolvePartyResolution', () => {
  it('prefers vendor alias, then vendor name, then agency name', () => {
    const lookup = maps({
      vendorsByName: new Map([['acme', { id: 'v1', name: 'Acme' }]]),
      agenciesByName: new Map([['beta', { id: 'a1', name: 'Beta' }]]),
      aliasToVendorId: { gamma: 'v2' },
    })

    expect(resolvePartyResolution('Acme', lookup)).toEqual({ vendorId: 'v1' })
    expect(resolvePartyResolution('Beta', lookup)).toEqual({ agencyId: 'a1' })
    expect(resolvePartyResolution('Gamma', lookup)).toEqual({ vendorId: 'v2' })
    expect(isPartyMasterResolved('Beta', lookup)).toBe(true)
    expect(isPartyMasterResolved('Unknown', lookup)).toBe(false)
  })

  it('matches vendor before agency when both share a name', () => {
    const lookup = maps({
      vendorsByName: new Map([['shared', { id: 'v1', name: 'Shared' }]]),
      agenciesByName: new Map([['shared', { id: 'a1', name: 'Shared' }]]),
    })
    expect(resolvePartyResolution('Shared', lookup)).toEqual({ vendorId: 'v1' })
  })
})

describe('resolveLoanPartyResolution', () => {
  it('prefers agency before vendor when both share a name', () => {
    const lookup = maps({
      vendorsByName: new Map([['shared', { id: 'v1', name: 'Shared' }]]),
      agenciesByName: new Map([['shared', { id: 'a1', name: 'Shared' }]]),
    })
    expect(resolveLoanPartyResolution('Shared', lookup)).toEqual({ agencyId: 'a1' })
    expect(isLoanPartyMasterResolved('Shared', lookup)).toBe(true)
  })

  it('falls back to vendor when agency is missing', () => {
    const lookup = maps({
      vendorsByName: new Map([['solo', { id: 'v1', name: 'Solo' }]]),
    })
    expect(resolveLoanPartyResolution('Solo', lookup)).toEqual({ vendorId: 'v1' })
  })
})
