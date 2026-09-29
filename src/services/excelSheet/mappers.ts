import type { SpreadsheetSheet } from '@prisma/client'
import { readFilter, readMerges, readRules } from '../../shared/spreadsheet/sheetRules.js'
import type { CellColumns, CellDto, CellFormat, CellValueInput, SheetDto, StoredCell } from './types.js'

const NO_VALUE: Omit<CellColumns, 'format'> = {
  valueType: null,
  textValue: null,
  numberValue: null,
  boolValue: null,
  dateValue: null,
  formula: null,
}

export function valueToColumns(value: CellValueInput | null): Omit<CellColumns, 'format'> {
  const base = { ...NO_VALUE }
  if (!value) return base
  switch (value.type) {
    case 'text':
      return { ...base, valueType: 'text', textValue: value.v }
    case 'number':
      return { ...base, valueType: 'number', numberValue: value.v }
    case 'boolean':
      return { ...base, valueType: 'boolean', boolValue: value.v }
    case 'date':
      return { ...base, valueType: 'date', dateValue: new Date(value.v) }
    case 'formula':
      return { ...base, valueType: 'formula', formula: value.v }
  }
}

export function cellValueOf(c: CellColumns): CellDto['v'] {
  switch (c.valueType) {
    case 'text':
    case 'error':
      return c.textValue
    case 'number':
      return c.numberValue
    case 'boolean':
      return c.boolValue
    case 'date':
      return c.dateValue ? c.dateValue.toISOString() : null
    case 'formula':
      return c.formula
    default:
      return null
  }
}

export function toCellDto(c: StoredCell): CellDto {
  return {
    row: c.rowIndex,
    col: c.colIndex,
    type: c.valueType,
    v: cellValueOf(c),
    format: c.format && Object.keys(c.format).length > 0 ? c.format : null,
    version: c.version,
  }
}

export function emptyCellDto(row: number, col: number): CellDto {
  return { row, col, type: null, v: null, format: null, version: 0 }
}

export function isEmptyCell(c: CellColumns): boolean {
  return c.valueType === null && (!c.format || Object.keys(c.format).length === 0)
}

function numberMap(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'number') out[k] = v
  }
  return out
}

export function toSheetDto(s: SpreadsheetSheet): SheetDto {
  return {
    id: s.id,
    name: s.name,
    position: s.position,
    rowCount: s.rowCount,
    columnCount: s.columnCount,
    frozenRows: s.frozenRows,
    frozenCols: s.frozenCols,
    columnWidths: numberMap(s.columnWidths),
    rowHeights: numberMap(s.rowHeights),
    merges: readMerges(s.merges),
    validations: readRules(s.validations),
    filter: readFilter(s.filter),
    revision: s.revision,
    structureVersion: s.structureVersion,
    version: s.version,
  }
}

export function normalizeFormat(format: CellFormat | null | undefined): CellFormat | null {
  if (!format) return null
  const entries = Object.entries(format).filter(([, v]) => v !== undefined && v !== null && v !== false)
  return entries.length ? (Object.fromEntries(entries) as CellFormat) : null
}
