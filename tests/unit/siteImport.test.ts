import { describe, expect, it } from 'vitest'
import {
  normalizeSiteRawRow,
  siteImportDuplicateKey,
  siteImportSchema,
} from '../../src/services/common/import/importRegistry.js'
import { importService } from '../../src/services/common/import/import.service.js'

describe('normalizeSiteRawRow', () => {
  it('maps Site and Site Name headers', () => {
    expect(normalizeSiteRawRow({ Site: ' Meerut ' })).toEqual({ site: 'Meerut' })
    expect(normalizeSiteRawRow({ 'Site Name': 'Auraiya' })).toEqual({ site: 'Auraiya' })
    expect(normalizeSiteRawRow({ Name: 'Nagpur' })).toEqual({ site: 'Nagpur' })
  })

  it('ignores a status column when present', () => {
    expect(normalizeSiteRawRow({ Site: 'Pune', status: 'inactive' })).toEqual({ site: 'Pune' })
  })
})

describe('siteImportSchema', () => {
  it('requires site name', () => {
    expect(siteImportSchema.safeParse({ site: 'A' }).success).toBe(true)
    expect(siteImportSchema.safeParse({ site: '' }).success).toBe(false)
  })
})

describe('siteImportDuplicateKey', () => {
  it('keys by site name case-insensitively', () => {
    expect(siteImportDuplicateKey({ site: 'Meerut Camp' })).toBe('meerut camp')
  })
})

describe('site import skip duplicates', () => {
  it('skips existing and in-file duplicates', async () => {
    const result = await importService.run(
      {
        resource: 'sites-test',
        schema: siteImportSchema,
        normalizeRawRow: normalizeSiteRawRow,
        shouldSkipNormalized: (n) => !n.site?.trim(),
        duplicateKey: siteImportDuplicateKey,
        existingPolicy: 'skip',
        findExistingKeys: async () => new Set(['existing site']),
        insertMany: async () => [],
      },
      [
        { Site: 'Existing Site' },
        { 'Site Name': 'New Site' },
        { Site: 'New Site' },
        { Site: '' },
      ],
      { dryRun: true },
    )

    expect(result.success).toBe(1)
    expect(result.skipped).toBe(2)
    expect(result.errors).toHaveLength(0)
  })
})
