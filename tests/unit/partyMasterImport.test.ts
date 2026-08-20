import { describe, expect, it } from 'vitest'
import {
  normalizePartyName,
  partyFromAgencyImportKey,
} from '../../src/services/common/import/partyMasterImport.js'
import { importService } from '../../src/services/common/import/import.service.js'
import {
  agencyImportDuplicateKey,
  agencyImportSchema,
  normalizeAgencyRawRow,
  normalizeVendorRawRow,
  vendorImportDuplicateKey,
  vendorImportSchema,
} from '../../src/services/common/import/importRegistry.js'

describe('partyMasterImport helpers', () => {
  it('normalizes party names case-insensitively', () => {
    expect(normalizePartyName('  Heer Construction  ')).toBe('heer construction')
  })

  it('extracts party from agency import key', () => {
    expect(partyFromAgencyImportKey('ahmedabad::heer construction')).toBe('heer construction')
    expect(partyFromAgencyImportKey('::solo agency')).toBe('solo agency')
  })
})

describe('cross-master vendor import skip', () => {
  it('skips vendor row when name exists as agency', async () => {
    const result = await importService.run(
      {
        resource: 'vendors-cross',
        schema: vendorImportSchema,
        normalizeRawRow: normalizeVendorRawRow,
        shouldSkipNormalized: (n) => !n.party?.trim(),
        duplicateKey: vendorImportDuplicateKey,
        existingPolicy: 'skip',
        findExistingKeys: async (keys) => {
          const existing = new Set<string>()
          const agencyNames = new Set(['existing agency'])
          for (const k of keys) {
            if (agencyNames.has(k)) existing.add(k)
          }
          return existing
        },
        insertMany: async () => [],
      },
      [{ Party: 'Existing Agency' }, { Party: 'Brand New Vendor' }],
      { dryRun: true },
    )

    expect(result.success).toBe(1)
    expect(result.skipped).toBe(1)
  })
})

describe('cross-master agency import skip', () => {
  it('skips agency row when party name exists as vendor', async () => {
    const key = agencyImportDuplicateKey({
      party: 'Shared Name',
      district: 'Pune',
      status: 'active',
    })

    const result = await importService.run(
      {
        resource: 'agencies-cross',
        schema: agencyImportSchema,
        normalizeRawRow: normalizeAgencyRawRow,
        shouldSkipNormalized: (n) => !n.party?.trim(),
        duplicateKey: agencyImportDuplicateKey,
        existingPolicy: 'skip',
        findExistingKeys: async (keys) => {
          const existing = new Set<string>()
          const vendorNames = new Set(['shared name'])
          for (const k of keys) {
            if (vendorNames.has(partyFromAgencyImportKey(k))) existing.add(k)
          }
          return existing
        },
        insertMany: async () => [],
      },
      [
        { Party: 'Shared Name', District: 'Pune' },
        { Party: 'Unique Agency', District: 'Mumbai' },
      ],
      { dryRun: true },
    )

    expect(result.success).toBe(1)
    expect(result.skipped).toBe(1)
    expect(key).toBe('pune::shared name')
  })
})
