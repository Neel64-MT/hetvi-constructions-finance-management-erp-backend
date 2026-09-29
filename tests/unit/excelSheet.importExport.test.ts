import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { toExcelValue } from '../../src/services/excelSheet/export.service.js'
import { parseWorkbook } from '../../src/services/excelSheet/import.service.js'
import { shiftSizeMap } from '../../src/services/excelSheet/structure.service.js'
import type { StoredCell } from '../../src/services/excelSheet/types.js'
import { formatFromNumFmt, numFmtFor } from '../../src/services/excelSheet/xlsxStyle.js'
import { FormulaEvaluator } from '../../src/shared/spreadsheet/formula/index.js'

async function workbookBuffer(build: (wb: ExcelJS.Workbook) => void): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  build(wb)
  return Buffer.from(await wb.xlsx.writeBuffer())
}

const cell = (partial: Partial<StoredCell>): StoredCell => ({
  rowIndex: 0,
  colIndex: 0,
  valueType: null,
  textValue: null,
  numberValue: null,
  boolValue: null,
  dateValue: null,
  formula: null,
  format: null,
  version: 1,
  ...partial,
})

describe('spreadsheet import parsing', () => {
  it('parses sheets, typed values, formulas and formatting', async () => {
    const buf = await workbookBuffer((wb) => {
      const ws = wb.addWorksheet('Data')
      ws.getCell('A1').value = 10
      ws.getCell('B1').value = 'Name'
      ws.getCell('B1').font = { bold: true, color: { argb: 'FFFF0000' } }
      ws.getCell('C1').value = true
      ws.getCell('D1').value = new Date(Date.UTC(2026, 0, 31))
      ws.getCell('E1').value = { formula: 'A1*2', result: 20 }
      ws.getCell('F1').value = { formula: 'HYPERLINK("http://x","y")', result: 'y' }
      ws.getCell('G1').value = { richText: [{ text: 'Rich ' }, { text: 'text' }] }
      ws.getCell('A2').value = 0.25
      ws.getCell('A2').numFmt = '0.00%'
      ws.getColumn(2).width = 20
      wb.addWorksheet('Summary')
    })

    const sheets = await parseWorkbook(buf)
    const s = sheets[0]
    expect(s.name).toBe('Data')
    expect(sheets[1].name).toBe('Summary')
    const at = (r: number, c: number) => s.cells.find((x) => x.rowIndex === r && x.colIndex === c)
    expect(at(0, 0)).toMatchObject({ valueType: 'number', numberValue: 10 })
    expect(at(0, 1)).toMatchObject({ valueType: 'text', textValue: 'Name', format: { b: true, fc: '#FF0000' } })
    expect(at(0, 2)).toMatchObject({ valueType: 'boolean', boolValue: true })
    expect(at(0, 3)?.valueType).toBe('date')
    expect(at(0, 4)).toMatchObject({ valueType: 'formula', formula: '=A1*2' })
    expect(at(0, 5)).toMatchObject({ valueType: 'text', textValue: 'y' })
    expect(at(0, 6)).toMatchObject({ valueType: 'text', textValue: 'Rich text' })
    expect(at(1, 0)?.format).toMatchObject({ nf: 'percent', dp: 2 })
    expect(s.columnWidths['1']).toBe(145)
  })

  it('rejects corrupted buffers and empty workbooks', async () => {
    await expect(parseWorkbook(Buffer.from('PK\u0003\u0004garbage'))).rejects.toThrow(/not a valid Excel/)
    await expect(parseWorkbook(Buffer.from('plain text'))).rejects.toThrow()
  })

  it('rejects sheets beyond the row limit', async () => {
    const buf = await workbookBuffer((wb) => {
      wb.addWorksheet('Big').getCell('A50001').value = 1
    })
    await expect(parseWorkbook(buf)).rejects.toThrow(/exceeds/)
  })
})

describe('spreadsheet export values', () => {
  const evaluatorFor = (cells: StoredCell[]) =>
    new FormulaEvaluator((r, c) => {
      const found = cells.find((x) => x.rowIndex === r && x.colIndex === c)
      if (!found) return undefined
      return found.valueType === 'formula'
        ? { value: null, formula: found.formula }
        : { value: found.numberValue ?? found.textValue }
    })

  it('writes safe formulas with cached results', () => {
    const a1 = cell({ valueType: 'number', numberValue: 4 })
    const b1 = cell({ valueType: 'formula', formula: '=A1*2', colIndex: 1 })
    expect(toExcelValue(b1, evaluatorFor([a1, b1]))).toEqual({ formula: 'A1*2', result: 8 })
  })

  it('writes unsafe formulas and formula-looking text as plain strings', () => {
    const ev = evaluatorFor([])
    expect(toExcelValue(cell({ valueType: 'formula', formula: '=cmd|"/c calc"!A1' }), ev)).toBe('=cmd|"/c calc"!A1')
    expect(toExcelValue(cell({ valueType: 'text', textValue: '=1+1' }), ev)).toBe('=1+1')
  })

  it('maps errors and division by zero', () => {
    const c = cell({ valueType: 'formula', formula: '=1/0' })
    expect(toExcelValue(c, evaluatorFor([c]))).toEqual({ formula: '1/0', result: { error: '#DIV/0!' } })
  })
})

describe('xlsx style helpers', () => {
  it('round-trips number formats', () => {
    for (const f of [
      { nf: 'decimal' as const, dp: 3 },
      { nf: 'percent' as const, dp: 1 },
      { nf: 'date' as const, df: 'yyyy-mm-dd' as const },
      { nf: 'text' as const },
      { nf: 'currency' as const, dp: 2 },
    ]) {
      expect(formatFromNumFmt(numFmtFor(f))).toMatchObject(f)
    }
  })

  it('re-keys size maps on insert/delete', () => {
    expect(shiftSizeMap({ '0': 10, '5': 50 }, { axis: 'row', kind: 'insert', index: 2, count: 3 })).toEqual({
      '0': 10,
      '8': 50,
    })
    expect(shiftSizeMap({ '0': 10, '2': 20, '5': 50 }, { axis: 'col', kind: 'delete', index: 1, count: 2 })).toEqual({
      '0': 10,
      '3': 50,
    })
  })
})
