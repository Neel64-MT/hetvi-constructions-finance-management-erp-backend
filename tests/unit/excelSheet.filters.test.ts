import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseWorkbook } from '../../src/services/excelSheet/import.service.js'
import { assertSheetRules } from '../../src/services/excelSheet/sheet.service.js'
import { customFilterCondition, filterFromElement, findElements } from '../../src/services/excelSheet/xlsxAutoFilter.js'
import {
  compileFilterColumn,
  conditionMatches,
  readFilter,
  shiftFilter,
  type SheetFilter,
} from '../../src/shared/spreadsheet/sheetRules.js'
import { filterSchema, updateSheetBodySchema } from '../../src/validators/excelSheet.validator.js'

const filter = (partial: Partial<SheetFilter> = {}): SheetFilter => ({
  range: { r1: 0, c1: 1, r2: 10, c2: 3 },
  columns: [{ col: 2, hidden: ['Closed'] }],
  ...partial,
})

describe('filter conditions', () => {
  it('matches text conditions case-insensitively', () => {
    expect(conditionMatches({ type: 'textContains', a: 'OPE' }, 'Open', null)).toBe(true)
    expect(conditionMatches({ type: 'textNotContains', a: 'ope' }, 'Open', null)).toBe(false)
    expect(conditionMatches({ type: 'textStartsWith', a: 'op' }, 'Open', null)).toBe(true)
    expect(conditionMatches({ type: 'textEndsWith', a: 'EN' }, 'Open', null)).toBe(true)
    expect(conditionMatches({ type: 'textIs', a: ' open ' }, 'Open', null)).toBe(true)
    expect(conditionMatches({ type: 'empty' }, '  ', null)).toBe(true)
    expect(conditionMatches({ type: 'notEmpty' }, '', null)).toBe(false)
  })

  it('compares numbers and falls back to text for equality', () => {
    expect(conditionMatches({ type: 'gt', a: '1,000' }, '1,500', 1500)).toBe(true)
    expect(conditionMatches({ type: 'gt', a: '10' }, 'abc', null)).toBe(false)
    expect(conditionMatches({ type: 'lte', a: '50%' }, '40%', 0.4)).toBe(true)
    expect(conditionMatches({ type: 'between', a: '10', b: '5' }, '7', 7)).toBe(true)
    expect(conditionMatches({ type: 'between', a: '5', b: '10' }, '11', 11)).toBe(false)
    expect(conditionMatches({ type: 'eq', a: '7' }, '7.00', 7)).toBe(true)
    expect(conditionMatches({ type: 'eq', a: 'abc' }, 'ABC', null)).toBe(true)
    expect(conditionMatches({ type: 'neq', a: 'abc' }, 'x', null)).toBe(true)
  })

  it('compiles hidden values, visible values and conditions', () => {
    const hide = compileFilterColumn({ col: 0, hidden: ['Closed', ''] })
    expect(hide('Open', null)).toBe(true)
    expect(hide('Closed', null)).toBe(false)
    expect(hide('', null)).toBe(false)
    const show = compileFilterColumn({ col: 0, visible: ['Open'] })
    expect(show('Open', null)).toBe(true)
    expect(show('New value', null)).toBe(false)
    const both = compileFilterColumn({ col: 0, hidden: ['Open'], condition: { type: 'gt', a: '5' } })
    expect(both('Open', null)).toBe(false)
    expect(both('6', 6)).toBe(true)
    expect(both('4', 4)).toBe(false)
  })
})

describe('filter storage', () => {
  it('shifts the range and columns with structural changes', () => {
    const f = filter()
    expect(shiftFilter(f, { axis: 'row', kind: 'insert', index: 5, count: 2 })?.range).toEqual({ r1: 0, c1: 1, r2: 12, c2: 3 })
    const ins = shiftFilter(f, { axis: 'col', kind: 'insert', index: 0, count: 1 })
    expect(ins).toEqual({ range: { r1: 0, c1: 2, r2: 10, c2: 4 }, columns: [{ col: 3, hidden: ['Closed'] }] })
    const del = shiftFilter(f, { axis: 'col', kind: 'delete', index: 2, count: 1 })
    expect(del).toEqual({ range: { r1: 0, c1: 1, r2: 10, c2: 2 }, columns: [] })
    expect(shiftFilter(f, { axis: 'col', kind: 'delete', index: 1, count: 3 })).toBeNull()
    expect(shiftFilter(null, { axis: 'row', kind: 'insert', index: 0, count: 1 })).toBeNull()
  })

  it('reads stored JSON defensively', () => {
    expect(readFilter(null)).toBeNull()
    expect(readFilter({ range: { r1: 2, c1: 0, r2: 1, c2: 0 } })).toBeNull()
    const f = readFilter({
      range: { r1: 0, c1: 0, r2: 5, c2: 2 },
      columns: [
        { col: 1, hidden: ['a', 3], visible: ['b'], condition: { type: 'gt', a: '1' } },
        { col: 9, hidden: ['x'] },
        { col: 2, condition: { type: 'script', a: 'x' } },
        'junk',
      ],
    })
    expect(f).toEqual({
      range: { r1: 0, c1: 0, r2: 5, c2: 2 },
      columns: [{ col: 1, hidden: ['a'], condition: { type: 'gt', a: '1' } }, { col: 2 }],
    })
  })

  it('validates filter bodies', () => {
    expect(filterSchema.safeParse(filter()).success).toBe(true)
    expect(updateSheetBodySchema.safeParse({ version: 1, filter: null }).success).toBe(true)
    const bad = [
      filter({ columns: [{ col: 5, hidden: ['x'] }] }),
      filter({ columns: [{ col: 2 }, { col: 2 }] }),
      filter({ columns: [{ col: 2, hidden: ['a'], visible: ['b'] }] }),
      filter({ columns: [{ col: 2, condition: { type: 'gt' } }] }),
      filter({ columns: [{ col: 2, condition: { type: 'between', a: '1' } }] }),
      filter({ columns: [{ col: 2, condition: { type: 'textContains', a: 'a\u0001' } }] }),
      filter({ columns: [{ col: 2, hidden: Array.from({ length: 2001 }, (_, i) => String(i)) }] }),
      { ...filter(), extra: true },
      filter({ range: { r1: 5, c1: 1, r2: 1, c2: 3 } }),
    ]
    for (const b of bad) expect(filterSchema.safeParse(b).success).toBe(false)
  })

  it('rejects a filter range outside the sheet', () => {
    const sheet = { rowCount: 10, columnCount: 5, frozenRows: 0, frozenCols: 0, merges: [] }
    expect(() => assertSheetRules(sheet, { filter: filter({ range: { r1: 0, c1: 0, r2: 10, c2: 1 } }) })).toThrow(/outside/)
    expect(() => assertSheetRules(sheet, { filter: filter({ range: { r1: 0, c1: 0, r2: 9, c2: 4 }, columns: [] }) })).not.toThrow()
  })
})

describe('xlsx AutoFilter import', () => {
  it('maps custom filters to conditions', () => {
    expect(customFilterCondition(undefined, '*abc*')).toEqual({ type: 'textContains', a: 'abc' })
    expect(customFilterCondition('equal', 'ab*')).toEqual({ type: 'textStartsWith', a: 'ab' })
    expect(customFilterCondition('equal', '*ab')).toEqual({ type: 'textEndsWith', a: 'ab' })
    expect(customFilterCondition('equal', '12')).toEqual({ type: 'eq', a: '12' })
    expect(customFilterCondition('equal', 'Open')).toEqual({ type: 'textIs', a: 'Open' })
    expect(customFilterCondition('equal', '')).toEqual({ type: 'empty' })
    expect(customFilterCondition('notEqual', ' ')).toEqual({ type: 'notEmpty' })
    expect(customFilterCondition('notEqual', '*x*')).toEqual({ type: 'textNotContains', a: 'x' })
    expect(customFilterCondition('greaterThan', '5')).toEqual({ type: 'gt', a: '5' })
    expect(customFilterCondition('lessThanOrEqual', '45292')).toEqual({ type: 'lte', a: '45292' })
    expect(customFilterCondition('equal', 'a~*b')).toEqual({ type: 'textIs', a: 'a*b' })
    expect(customFilterCondition('equal', 'a*b')).toBeNull()
    expect(customFilterCondition('equal', 'a?b')).toBeNull()
    expect(customFilterCondition('greaterThan', 'abc')).toBeNull()
    expect(customFilterCondition('notEqual', 'ab*')).toBeNull()
  })

  it('reads an autoFilter element, clipping it and skipping unsupported criteria', () => {
    const xml = `<x:autoFilter ref="B2:E50"><x:filterColumn colId="0"><x:filters blank="1"><x:filter val="Open &amp; new"/><x:filter val="Closed"/></x:filters></x:filterColumn>
      <x:filterColumn colId="1"><x:customFilters and="1"><x:customFilter operator="greaterThanOrEqual" val="10"/><x:customFilter operator="lessThanOrEqual" val="20"/></x:customFilters></x:filterColumn>
      <x:filterColumn colId="2"><x:top10 val="10"/></x:filterColumn>
      <x:filterColumn colId="3"><x:filters><x:dateGroupItem year="2024" dateTimeGrouping="year"/></x:filters></x:filterColumn>
      <x:filterColumn colId="9"><x:filters><x:filter val="a"/></x:filters></x:filterColumn></x:autoFilter>`
    const [el] = findElements(xml, 'autoFilter')
    expect(filterFromElement(el, 30, 26)).toEqual({
      range: { r1: 1, c1: 1, r2: 29, c2: 4 },
      columns: [
        { col: 1, visible: ['Open & new', 'Closed', ''] },
        { col: 2, condition: { type: 'between', a: '10', b: '20' } },
      ],
    })
    expect(filterFromElement(el, 1, 26)).toBeNull()
  })

  async function workbookWithFilter(inject: (sheetXml: string) => string, table = false): Promise<Buffer> {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Data')
    ws.addRow(['Status', 'Amount'])
    ws.addRow(['Open', 10])
    ws.addRow(['Closed', 20])
    if (table) {
      ws.addTable({
        name: 'Tbl',
        ref: 'D1',
        headerRow: true,
        columns: [{ name: 'Name', filterButton: true }, { name: 'Qty', filterButton: true }],
        rows: [['x', 1], ['y', 2]],
      })
    } else {
      ws.autoFilter = 'A1:B3'
    }
    wb.addWorksheet('Other').addRow(['no filter'])
    const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer())
    const path = table ? 'xl/tables/table1.xml' : 'xl/worksheets/sheet1.xml'
    zip.file(path, inject(await zip.file(path)!.async('string')))
    return zip.generateAsync({ type: 'nodebuffer' })
  }

  it('detects a sheet AutoFilter with criteria on import', async () => {
    const buf = await workbookWithFilter((xml) =>
      xml.replace(
        /<autoFilter ref="A1:B3"\s*\/>/,
        '<autoFilter ref="A1:B3"><filterColumn colId="0"><filters><filter val="Open"/></filters></filterColumn></autoFilter>',
      ),
    )
    const sheets = await parseWorkbook(buf)
    expect(sheets[0].filter).toEqual({ range: { r1: 0, c1: 0, r2: 2, c2: 1 }, columns: [{ col: 0, visible: ['Open'] }] })
    expect(sheets[1].filter).toBeNull()
  })

  it('falls back to a table filter', async () => {
    const buf = await workbookWithFilter(
      (xml) =>
        xml.replace(
          /<filterColumn colId="1"[^>]*\/>/,
          '<filterColumn colId="1"><customFilters><customFilter operator="greaterThan" val="1"/></customFilters></filterColumn>',
        ),
      true,
    )
    const sheets = await parseWorkbook(buf)
    expect(sheets[0].filter).toEqual({
      range: { r1: 0, c1: 3, r2: 2, c2: 4 },
      columns: [{ col: 4, condition: { type: 'gt', a: '1' } }],
    })
  })

  it('imports normally when the workbook has no filters', async () => {
    const wb = new ExcelJS.Workbook()
    wb.addWorksheet('Plain').addRow(['a', 1])
    const sheets = await parseWorkbook(Buffer.from(await wb.xlsx.writeBuffer()))
    expect(sheets[0].filter).toBeNull()
  })
})
