import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  agencyImportDuplicateKey,
  agencyImportSchema,
  normalizeAgencyRawRow,
} from '../../src/services/common/import/importRegistry.js'
import { importService } from '../../src/services/common/import/import.service.js'

describe('normalizeAgencyRawRow', () => {
  it('maps Party and District headers', () => {
    expect(normalizeAgencyRawRow({ Party: ' Heer ', District: ' Aurangabad ' })).toEqual({
      party: 'Heer',
      district: 'Aurangabad',
    })
  })

  it('accepts Party Name / Agency / Agency Name aliases', () => {
    expect(normalizeAgencyRawRow({ 'Party Name': 'Acme', District: 'Pune' })).toMatchObject({
      party: 'Acme',
      district: 'Pune',
    })
    expect(normalizeAgencyRawRow({ Agency: 'Beta', District: 'Pune' })).toMatchObject({
      party: 'Beta',
      district: 'Pune',
    })
    expect(normalizeAgencyRawRow({ 'Agency Name': 'Gamma', District: 'Surat' })).toMatchObject({
      party: 'Gamma',
      district: 'Surat',
    })
  })

  it('ignores a status column when present', () => {
    expect(
      normalizeAgencyRawRow({ Party: 'Solo', District: '', status: 'inactive' }),
    ).toEqual({
      party: 'Solo',
      district: '',
    })
  })

  it('accepts import rows with party only (no district column value)', () => {
    expect(normalizeAgencyRawRow({ Party: 'Solo Agency' })).toEqual({
      party: 'Solo Agency',
      district: '',
    })
  })

  it('maps Party Name header values', () => {
    expect(
      normalizeAgencyRawRow({ 'Party Name': 'Hetvi Construction Ltd (HO Branch)', District: 'Ahmedabad' }),
    ).toMatchObject({
      party: 'Hetvi Construction Ltd (HO Branch)',
      district: 'Ahmedabad',
    })
  })
})

describe('agencyImportSchema', () => {
  it('requires party; district is optional', () => {
    expect(agencyImportSchema.safeParse({ party: 'A', district: 'B' }).success).toBe(true)
    expect(agencyImportSchema.safeParse({ party: 'A' }).success).toBe(true)
    expect(agencyImportSchema.safeParse({ party: '', district: 'B' }).success).toBe(false)
    expect(agencyImportSchema.safeParse({ party: 'A', district: '' }).success).toBe(true)
  })

  it('defaults district to empty string and does not require status', () => {
    const parsed = agencyImportSchema.parse({ party: 'A' })
    expect(parsed.district).toBe('')
    expect('status' in parsed).toBe(false)
  })
})

describe('agencyImportDuplicateKey', () => {
  it('keys by district and party case-insensitively', () => {
    expect(
      agencyImportDuplicateKey({ party: 'Heer Construction', district: 'Aurangabad' }),
    ).toBe('aurangabad::heer construction')
  })

  it('keys agencies without district separately from district-scoped names', () => {
    const withDistrict = agencyImportDuplicateKey({ party: 'Acme', district: 'Pune' })
    const withoutDistrict = agencyImportDuplicateKey({ party: 'Acme', district: '' })
    expect(withDistrict).not.toBe(withoutDistrict)
  })
})

describe('importService existingPolicy', () => {
  const schema = z.object({ name: z.string().min(1) })

  it('skips existing DB rows when existingPolicy is skip', async () => {
    const result = await importService.run(
      {
        resource: 'test-skip',
        schema,
        duplicateKey: (row) => row.name.toLowerCase(),
        existingPolicy: 'skip',
        findExistingKeys: async () => new Set(['existing']),
        insertMany: async () => [],
      },
      [{ name: 'existing' }, { name: 'new-one' }],
      { dryRun: true },
    )

    expect(result.success).toBe(1)
    expect(result.skipped).toBe(1)
    expect(result.failed).toBe(0)
    expect(result.errors).toHaveLength(0)
  })

  it('reports existing DB rows as errors by default', async () => {
    const result = await importService.run(
      {
        resource: 'test-error',
        schema,
        duplicateKey: (row) => row.name.toLowerCase(),
        findExistingKeys: async () => new Set(['existing']),
        insertMany: async () => [],
      },
      [{ name: 'existing' }, { name: 'new-one' }],
      { dryRun: true },
    )

    expect(result.success).toBe(1)
    expect(result.skipped).toBeUndefined()
    expect(result.failed).toBe(1)
    expect(result.errors.some((e) => e.message.includes('Already exists'))).toBe(true)
  })

  it('skips in-file duplicates when existingPolicy is skip', async () => {
    const result = await importService.run(
      {
        resource: 'test-infile-skip',
        schema,
        duplicateKey: (row) => row.name.toLowerCase(),
        existingPolicy: 'skip',
        findExistingKeys: async () => new Set(),
        insertMany: async () => [],
      },
      [{ name: 'Same Party' }, { name: 'Same Party' }, { name: 'Other' }],
      { dryRun: true },
    )

    expect(result.success).toBe(2)
    expect(result.skipped).toBe(1)
    expect(result.failed).toBe(0)
    expect(result.errors).toHaveLength(0)
  })

  it('runs prepareRows and surfaces district validation errors', async () => {
    const result = await importService.run(
      {
        resource: 'test-prepare',
        schema: agencyImportSchema,
        normalizeRawRow: normalizeAgencyRawRow,
        prepareRows: async (rows, rowNumbers) => {
          const prepared = []
          const errors = []
          for (let i = 0; i < rows.length; i++) {
            if (rows[i].district === 'Unknown') {
              errors.push({ row: rowNumbers[i], field: 'district', message: 'Unknown district' })
            } else {
              prepared.push({ ...rows[i], districtId: 'dist-1' })
            }
          }
          return { rows: prepared, errors }
        },
        insertMany: async () => [],
      },
      [
        { Party: 'Good', District: 'Aurangabad' },
        { Party: 'Bad', District: 'Unknown' },
      ],
      { dryRun: true },
    )

    expect(result.success).toBe(1)
    expect(result.failed).toBe(1)
    expect(result.errors[0]?.field).toBe('district')
  })
})
