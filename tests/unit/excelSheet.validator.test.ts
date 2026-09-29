import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { SPREADSHEET_LIMITS as L } from '../../src/services/excelSheet/limits.js'
import {
  bulkUpdateCellsBodySchema,
  cellFormatSchema,
  readRangeQuerySchema,
  sheetNameSchema,
  sheetParamsSchema,
  structureBodySchema,
  updateSheetBodySchema,
} from '../../src/validators/excelSheet.validator.js'

const batch = (changes: unknown[]) => ({ clientBatchId: randomUUID(), structureVersion: 1, changes })

describe('excel sheet validators', () => {
  it('accepts typed cell values', () => {
    const r = bulkUpdateCellsBodySchema.safeParse(
      batch([
        { row: 0, col: 0, baseVersion: 0, value: { type: 'number', v: 1.5 } },
        { row: 0, col: 1, baseVersion: 3, value: { type: 'text', v: 'a' } },
        { row: 1, col: 0, baseVersion: 0, value: { type: 'boolean', v: false } },
        { row: 1, col: 1, baseVersion: 0, value: { type: 'date', v: '2026-09-29' } },
        { row: 2, col: 0, baseVersion: 0, value: { type: 'formula', v: '=SUM(A1:A2)' } },
        { row: 2, col: 1, baseVersion: 0, value: null },
        { row: 3, col: 1, baseVersion: 0, format: { b: true, ha: 'center', bg: '#FFFFFF' } },
      ]),
    )
    expect(r.success).toBe(true)
  })

  it('rejects invalid cells', () => {
    const bad = [
      { row: -1, col: 0, baseVersion: 0, value: { type: 'text', v: 'x' } },
      { row: L.MAX_ROWS, col: 0, baseVersion: 0, value: { type: 'text', v: 'x' } },
      { row: 0, col: L.MAX_COLS, baseVersion: 0, value: { type: 'text', v: 'x' } },
      { row: 0, col: 0, baseVersion: 0, value: { type: 'number', v: Infinity } },
      { row: 0, col: 0, baseVersion: 0, value: { type: 'date', v: 'not-a-date' } },
      { row: 0, col: 0, baseVersion: 0, value: { type: 'formula', v: 'SUM(A1)' } },
      { row: 0, col: 0, baseVersion: 0, value: { type: 'script', v: 'x' } },
      { row: 0, col: 0, baseVersion: 0 },
      { row: 0, col: 0, baseVersion: 0, value: { type: 'text', v: 'x' }, extra: 1 },
    ]
    for (const change of bad) {
      expect(bulkUpdateCellsBodySchema.safeParse(batch([change])).success).toBe(false)
    }
  })

  it('limits batch size and requires a UUID batch id', () => {
    const many = Array.from({ length: L.MAX_BATCH_CELLS + 1 }, (_, i) => ({
      row: i % 1000,
      col: 0,
      baseVersion: 0,
      value: { type: 'number', v: i },
    }))
    expect(bulkUpdateCellsBodySchema.safeParse(batch(many)).success).toBe(false)
    expect(bulkUpdateCellsBodySchema.safeParse({ ...batch([]), clientBatchId: 'abc' }).success).toBe(false)
  })

  it('validates formats strictly', () => {
    expect(cellFormatSchema.safeParse({ bg: 'red' }).success).toBe(false)
    expect(cellFormatSchema.safeParse({ fs: 200 }).success).toBe(false)
    expect(cellFormatSchema.safeParse({ onclick: 'x' }).success).toBe(false)
    expect(cellFormatSchema.safeParse({ bd: { t: { s: 'thin', c: '#000000' } } }).success).toBe(true)
  })

  it('parses ranges in A1 and numeric form with limits', () => {
    expect(readRangeQuerySchema.parse({ range: 'B2:A1' })).toEqual({ r1: 0, c1: 0, r2: 1, c2: 1 })
    expect(readRangeQuerySchema.parse({ r1: '0', c1: '0', r2: '99', c2: '25' })).toEqual({
      r1: 0,
      c1: 0,
      r2: 99,
      c2: 25,
    })
    expect(readRangeQuerySchema.safeParse({ range: 'A1:ZZZ99999' }).success).toBe(false)
    expect(readRangeQuerySchema.safeParse({ range: 'A1:SL50000' }).success).toBe(false)
    expect(readRangeQuerySchema.safeParse({ range: 'not a range' }).success).toBe(false)
    expect(readRangeQuerySchema.safeParse({}).success).toBe(false)
  })

  it('validates sheet names like Excel', () => {
    expect(sheetNameSchema.safeParse('Data 2026').success).toBe(true)
    for (const bad of ['', 'a/b', 'x[1]', 'q?', "'quoted'", 'x'.repeat(32)]) {
      expect(sheetNameSchema.safeParse(bad).success).toBe(false)
    }
  })

  it('validates ids and structural operations', () => {
    expect(sheetParamsSchema.safeParse({ id: 'x', sheetId: randomUUID() }).success).toBe(false)
    expect(
      structureBodySchema.safeParse({ clientBatchId: randomUUID(), structureVersion: 1, op: 'insert', index: 0, count: 0 })
        .success,
    ).toBe(false)
    expect(
      structureBodySchema.safeParse({ clientBatchId: randomUUID(), structureVersion: 1, op: 'drop', index: 0, count: 1 })
        .success,
    ).toBe(false)
    expect(updateSheetBodySchema.safeParse({ version: 1 }).success).toBe(false)
    expect(updateSheetBodySchema.safeParse({ version: 1, columnWidths: { '0': 5 } }).success).toBe(false)
    expect(updateSheetBodySchema.safeParse({ version: 1, columnWidths: { '0': 120 } }).success).toBe(true)
  })
})
