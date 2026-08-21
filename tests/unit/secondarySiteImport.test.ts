import { describe, expect, it } from 'vitest'
import {
  normalizeSecondarySiteRawRow,
  secondarySiteImportDuplicateKey,
  secondarySiteImportSchema,
} from '../../src/services/common/import/importRegistry.js'
import { importService } from '../../src/services/common/import/import.service.js'

describe('normalizeSecondarySiteRawRow', () => {
  it('maps Secondary Site Name and Site headers', () => {
    expect(
      normalizeSecondarySiteRawRow({
        'Secondary Site Name': ' Camp A ',
        Site: ' Meerut ',
      }),
    ).toEqual({ name: 'Camp A', site: 'Meerut' })
  })

  it('accepts Site Name for main site and secondary aliases', () => {
    expect(
      normalizeSecondarySiteRawRow({
        'Secondary Site': 'Block 1',
        'Site Name': 'Auraiya',
      }),
    ).toMatchObject({ name: 'Block 1', site: 'Auraiya' })

    expect(
      normalizeSecondarySiteRawRow({
        'Reference Site Name': 'Yard',
        Site: 'Nagpur',
      }),
    ).toMatchObject({ name: 'Yard', site: 'Nagpur' })

    expect(
      normalizeSecondarySiteRawRow({
        Name: 'Store',
        'Main Site': 'Pune',
      }),
    ).toMatchObject({ name: 'Store', site: 'Pune' })
  })
})

describe('secondarySiteImportSchema', () => {
  it('requires name and site', () => {
    expect(secondarySiteImportSchema.safeParse({ name: 'A', site: 'B' }).success).toBe(true)
    expect(secondarySiteImportSchema.safeParse({ name: '', site: 'B' }).success).toBe(false)
    expect(secondarySiteImportSchema.safeParse({ name: 'A', site: '' }).success).toBe(false)
    expect(secondarySiteImportSchema.safeParse({ name: 'A' }).success).toBe(false)
  })
})

describe('secondarySiteImportDuplicateKey', () => {
  it('keys by main site and secondary name case-insensitively', () => {
    expect(
      secondarySiteImportDuplicateKey({ name: 'Camp A', site: 'Meerut' }),
    ).toBe('meerut::camp a')
  })
})

describe('secondary site import skip duplicates', () => {
  it('skips existing and in-file duplicates', async () => {
    const result = await importService.run(
      {
        resource: 'secondary-sites-test',
        schema: secondarySiteImportSchema,
        normalizeRawRow: normalizeSecondarySiteRawRow,
        shouldSkipNormalized: (n) => !n.name?.trim(),
        duplicateKey: secondarySiteImportDuplicateKey,
        existingPolicy: 'skip',
        findExistingKeys: async () => new Set(['meerut::existing camp']),
        prepareRows: async (rows) => ({
          rows: rows.map((r) => ({ ...r, siteId: 'site-1' })),
          errors: [],
        }),
        insertMany: async () => [],
      },
      [
        { 'Secondary Site Name': 'Existing Camp', Site: 'Meerut' },
        { 'Secondary Site Name': 'New Camp', 'Site Name': 'Meerut' },
        { Secondary: 'x', Site: 'Meerut' },
        { 'Secondary Site Name': 'New Camp', Site: 'Meerut' },
        { 'Secondary Site Name': '', Site: 'Meerut' },
      ],
      { dryRun: true },
    )

    expect(result.success).toBe(1)
    expect(result.skipped).toBe(2)
    expect(result.errors).toHaveLength(0)
  })
})
