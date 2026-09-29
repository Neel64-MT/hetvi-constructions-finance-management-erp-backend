import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { assertDropdownValues } from '../../src/services/excelSheet/cell.service.js'
import {
  DropdownListSheet,
  inlineListFormula,
  writeDropdowns,
  writeMerges,
} from '../../src/services/excelSheet/export.service.js'
import { cellsToRanges, parseWorkbook } from '../../src/services/excelSheet/import.service.js'
import { assertSheetRules } from '../../src/services/excelSheet/sheet.service.js'
import {
  findOverlap,
  optionFor,
  ruleAccepts,
  shiftMerges,
  shiftRange,
  shiftRules,
  subtractRange,
  type DropdownRule,
} from '../../src/shared/spreadsheet/sheetRules.js'
import { mergesSchema, updateSheetBodySchema, validationsSchema } from '../../src/validators/excelSheet.validator.js'

const rule = (partial: Partial<DropdownRule> = {}): DropdownRule => ({
  id: 'r1',
  range: { r1: 1, c1: 1, r2: 5, c2: 1 },
  type: 'list',
  options: [{ value: 'Open' }, { value: 'Closed', color: '#c8e6c9' }, { value: '10' }],
  strict: true,
  ...partial,
})

describe('sheet rule geometry', () => {
  it('shifts ranges on insert', () => {
    const r = { r1: 5, c1: 0, r2: 8, c2: 2 }
    expect(shiftRange(r, { axis: 'row', kind: 'insert', index: 2, count: 3 })).toEqual({ ...r, r1: 8, r2: 11 })
    expect(shiftRange(r, { axis: 'row', kind: 'insert', index: 6, count: 2 })).toEqual({ ...r, r2: 10 })
    expect(shiftRange(r, { axis: 'row', kind: 'insert', index: 9, count: 2 })).toEqual(r)
    expect(shiftRange(r, { axis: 'col', kind: 'insert', index: 1, count: 1 })).toEqual({ ...r, c2: 3 })
  })

  it('shrinks or drops ranges on delete', () => {
    const r = { r1: 5, c1: 0, r2: 8, c2: 2 }
    expect(shiftRange(r, { axis: 'row', kind: 'delete', index: 6, count: 2 })).toEqual({ ...r, r2: 6 })
    expect(shiftRange(r, { axis: 'row', kind: 'delete', index: 3, count: 2 })).toEqual({ ...r, r1: 3, r2: 6 })
    expect(shiftRange(r, { axis: 'row', kind: 'delete', index: 4, count: 3 })).toEqual({ ...r, r1: 4, r2: 5 })
    expect(shiftRange(r, { axis: 'row', kind: 'delete', index: 5, count: 4 })).toBeNull()
    expect(shiftRange(r, { axis: 'row', kind: 'delete', index: 20, count: 4 })).toEqual(r)
  })

  it('drops merges that collapse to a single cell', () => {
    const merges = [{ r1: 0, c1: 0, r2: 0, c2: 1 }, { r1: 2, c1: 0, r2: 3, c2: 0 }]
    expect(shiftMerges(merges, { axis: 'col', kind: 'delete', index: 1, count: 1 })).toEqual([{ r1: 2, c1: 0, r2: 3, c2: 0 }])
    expect(shiftRules([rule()], { axis: 'col', kind: 'delete', index: 1, count: 1 })).toEqual([])
  })

  it('subtracts and detects overlaps', () => {
    const a = { r1: 0, c1: 0, r2: 4, c2: 4 }
    const parts = subtractRange(a, { r1: 1, c1: 1, r2: 2, c2: 2 })
    expect(parts.reduce((n, p) => n + (p.r2 - p.r1 + 1) * (p.c2 - p.c1 + 1), 0)).toBe(25 - 4)
    expect(findOverlap(parts)).toBeNull()
    expect(subtractRange(a, { r1: 10, c1: 10, r2: 11, c2: 11 })).toEqual([a])
    expect(findOverlap([a, { r1: 4, c1: 4, r2: 5, c2: 5 }])).not.toBeNull()
  })
})

describe('dropdown values', () => {
  it('matches options exactly or case-insensitively', () => {
    expect(optionFor(rule(), 'closed')?.value).toBe('Closed')
    expect(optionFor(rule(), 'Pending')).toBeUndefined()
  })

  it('accepts listed values, blanks and formulas only', () => {
    expect(ruleAccepts(rule(), { type: 'text', v: 'Open' })).toBe(true)
    expect(ruleAccepts(rule(), { type: 'number', v: 10 })).toBe(true)
    expect(ruleAccepts(rule(), { type: 'formula', v: '=A1' })).toBe(true)
    expect(ruleAccepts(rule(), null)).toBe(true)
    expect(ruleAccepts(rule(), { type: 'text', v: 'open' })).toBe(false)
    expect(ruleAccepts(rule(), { type: 'text', v: 'Other' })).toBe(false)
  })

  it('rejects writes outside strict lists on the server', () => {
    const change = (row: number, v: string) => ({ row, col: 1, baseVersion: 0, value: { type: 'text' as const, v } })
    expect(() => assertDropdownValues([rule()], [change(2, 'Open'), change(9, 'Anything')])).not.toThrow()
    expect(() => assertDropdownValues([rule()], [change(2, 'Nope')])).toThrow(/B3 only accepts/)
    expect(() => assertDropdownValues([rule({ strict: false })], [change(2, 'Nope')])).not.toThrow()
    expect(() => assertDropdownValues([rule()], [{ row: 2, col: 1, baseVersion: 0, value: null }])).not.toThrow()
  })
})

describe('merge and dropdown validators', () => {
  it('validates merges', () => {
    expect(mergesSchema.safeParse([{ r1: 0, c1: 0, r2: 1, c2: 1 }]).success).toBe(true)
    expect(mergesSchema.safeParse([{ r1: 0, c1: 0, r2: 0, c2: 0 }]).success).toBe(false)
    expect(mergesSchema.safeParse([{ r1: 2, c1: 0, r2: 1, c2: 1 }]).success).toBe(false)
    expect(mergesSchema.safeParse([{ r1: 0, c1: 0, r2: 1, c2: 1 }, { r1: 1, c1: 1, r2: 2, c2: 2 }]).success).toBe(false)
  })

  it('validates dropdown rules', () => {
    expect(validationsSchema.safeParse([rule()]).success).toBe(true)
    expect(validationsSchema.safeParse([rule({ options: [] })]).success).toBe(false)
    expect(validationsSchema.safeParse([rule({ options: [{ value: 'A' }, { value: 'a' }] })]).success).toBe(false)
    expect(validationsSchema.safeParse([rule({ options: [{ value: '  ' }] })]).success).toBe(false)
    expect(validationsSchema.safeParse([rule({ options: [{ value: 'A', color: 'red' }] })]).success).toBe(false)
    expect(validationsSchema.safeParse([rule(), rule({ id: 'r2', range: { r1: 5, c1: 1, r2: 6, c2: 1 } })]).success).toBe(false)
    expect(updateSheetBodySchema.safeParse({ version: 1, validations: [rule()] }).success).toBe(true)
  })

  it('keeps merges inside the sheet and off frozen boundaries', () => {
    const sheet = { rowCount: 100, columnCount: 26, frozenRows: 1, frozenCols: 0, merges: [] }
    expect(() => assertSheetRules(sheet, { merges: [{ r1: 1, c1: 0, r2: 2, c2: 3 }] })).not.toThrow()
    expect(() => assertSheetRules(sheet, { merges: [{ r1: 0, c1: 0, r2: 1, c2: 0 }] })).toThrow(/frozen/)
    expect(() => assertSheetRules(sheet, { merges: [{ r1: 99, c1: 0, r2: 100, c2: 0 }] })).toThrow(/outside/)
    expect(() => assertSheetRules({ ...sheet, merges: [{ r1: 3, c1: 0, r2: 5, c2: 0 }] }, { frozenRows: 4 })).toThrow(/frozen/)
  })
})

describe('xlsx merges and dropdowns', () => {
  it('builds inline list formulas only when Excel allows it', () => {
    expect(inlineListFormula([{ value: 'A' }, { value: 'Say "hi"' }])).toBe('"A,Say ""hi"""')
    expect(inlineListFormula([{ value: 'a,b' }])).toBeNull()
    expect(inlineListFormula(Array.from({ length: 100 }, (_, i) => ({ value: `Option ${i}` })))).toBeNull()
  })

  it('groups cells into rectangles', () => {
    const cells = [
      { row: 0, col: 0 }, { row: 0, col: 1 }, { row: 1, col: 0 }, { row: 1, col: 1 }, { row: 3, col: 5 },
    ]
    expect(cellsToRanges(cells)).toEqual([{ r1: 0, c1: 0, r2: 1, c2: 1 }, { r1: 3, c1: 5, r2: 3, c2: 5 }])
  })

  it('round-trips merges and dropdowns through a workbook', async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Tasks')
    ws.getCell('A1').value = 'Title'
    ws.getCell('B1').value = 'Should not leak into B1'
    const lists = new DropdownListSheet(['Tasks'])
    writeMerges(ws, [{ r1: 0, c1: 0, r2: 0, c2: 2 }])
    const long = Array.from({ length: 60 }, (_, i) => ({ value: `Item number ${i}` }))
    writeDropdowns(
      ws,
      [rule({ range: { r1: 1, c1: 1, r2: 3, c2: 1 } }), rule({ id: 'r2', range: { r1: 1, c1: 3, r2: 2, c2: 3 }, options: long, strict: false })],
      { rowCount: 1000, columnCount: 26 },
      lists,
    )
    lists.flush(wb)
    const sheets = await parseWorkbook(Buffer.from(await wb.xlsx.writeBuffer()))

    expect(sheets.map((s) => s.name)).toEqual(['Tasks'])
    const s = sheets[0]
    expect(s.merges).toEqual([{ r1: 0, c1: 0, r2: 0, c2: 2 }])
    expect(s.cells.filter((c) => c.rowIndex === 0).map((c) => c.textValue)).toEqual(['Title'])
    expect(s.validations).toHaveLength(2)
    const status = s.validations.find((v) => v.range.c1 === 1)!
    expect(status).toMatchObject({ range: { r1: 1, c1: 1, r2: 3, c2: 1 }, strict: true })
    expect(status.options.map((o) => o.value)).toEqual(['Open', 'Closed', '10'])
    const items = s.validations.find((v) => v.range.c1 === 3)!
    expect(items.strict).toBe(false)
    expect(items.options).toHaveLength(60)
  })
})
