import { describe, expect, it } from 'vitest'
import {
  normalizeVendorRawRow,
  vendorImportDuplicateKey,
  vendorImportSchema,
} from '../../src/services/common/import/importRegistry.js'
import { importService } from '../../src/services/common/import/import.service.js'

describe('normalizeVendorRawRow', () => {
  it('maps Party / Party Name / Vendor aliases', () => {
    expect(normalizeVendorRawRow({ Party: ' Heer ' })).toEqual({
      party: 'Heer',
      status: 'active',
    })
    expect(normalizeVendorRawRow({ 'Party Name': 'Acme' })).toMatchObject({ party: 'Acme' })
    expect(normalizeVendorRawRow({ Vendor: 'Beta' })).toMatchObject({ party: 'Beta' })
    expect(normalizeVendorRawRow({ 'Vendor Name': 'Gamma' })).toMatchObject({ party: 'Gamma' })
    expect(normalizeVendorRawRow({ Agency: 'Delta' })).toMatchObject({ party: 'Delta' })
  })
})

describe('vendorImportSchema', () => {
  it('requires party name', () => {
    expect(vendorImportSchema.safeParse({ party: 'A' }).success).toBe(true)
    expect(vendorImportSchema.safeParse({ party: '' }).success).toBe(false)
  })
})

describe('vendorImportDuplicateKey', () => {
  it('keys by party name case-insensitively', () => {
    expect(vendorImportDuplicateKey({ party: 'Heer Construction', status: 'active' })).toBe(
      'heer construction',
    )
  })
})

describe('vendor import skip duplicates', () => {
  it('skips existing and in-file duplicates', async () => {
    const result = await importService.run(
      {
        resource: 'vendors-test',
        schema: vendorImportSchema,
        normalizeRawRow: normalizeVendorRawRow,
        shouldSkipNormalized: (n) => !n.party?.trim(),
        duplicateKey: vendorImportDuplicateKey,
        existingPolicy: 'skip',
        findExistingKeys: async () => new Set(['existing vendor']),
        insertMany: async () => [],
      },
      [
        { Party: 'Existing Vendor' },
        { Party: 'New Vendor' },
        { Party: 'New Vendor' },
        { Party: '' },
      ],
      { dryRun: true },
    )

    expect(result.success).toBe(1)
    expect(result.skipped).toBe(2)
    expect(result.errors).toHaveLength(0)
  })
})
