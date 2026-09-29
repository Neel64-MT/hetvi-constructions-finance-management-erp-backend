import type { SpreadsheetCellType, SpreadsheetRole } from '@prisma/client'
import type { CellRange } from '../../shared/spreadsheet/address.js'
import type { DropdownRule, SheetFilter } from '../../shared/spreadsheet/sheetRules.js'

export type { SpreadsheetCellType, SpreadsheetRole }

export type BorderLine = { s: 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted'; c?: string }

/** Compact cell formatting stored in `spreadsheet_cells.format` (validated by a strict Zod schema). */
export interface CellFormat {
  b?: boolean
  i?: boolean
  u?: boolean
  s?: boolean
  fs?: number
  ha?: 'left' | 'center' | 'right'
  va?: 'top' | 'middle' | 'bottom'
  wrap?: boolean
  nf?: 'general' | 'number' | 'decimal' | 'currency' | 'percent' | 'date' | 'datetime' | 'text'
  dp?: number
  df?: 'dd/mm/yyyy' | 'mm/dd/yyyy' | 'yyyy-mm-dd' | 'dd-mmm-yyyy'
  fc?: string
  bg?: string
  bd?: { t?: BorderLine; r?: BorderLine; b?: BorderLine; l?: BorderLine }
}

export type CellValueInput =
  | { type: 'text'; v: string }
  | { type: 'number'; v: number }
  | { type: 'boolean'; v: boolean }
  | { type: 'date'; v: string }
  | { type: 'formula'; v: string }

export interface CellDto {
  row: number
  col: number
  type: SpreadsheetCellType | null
  v: string | number | boolean | null
  format: CellFormat | null
  version: number
}

/** Column values persisted for a cell (camelCase mirror of spreadsheet_cells). */
export interface CellColumns {
  valueType: SpreadsheetCellType | null
  textValue: string | null
  numberValue: number | null
  boolValue: boolean | null
  dateValue: Date | null
  formula: string | null
  format: CellFormat | null
}

export interface StoredCell extends CellColumns {
  rowIndex: number
  colIndex: number
  version: number
}

export interface CellWrite extends CellColumns {
  rowIndex: number
  colIndex: number
}

export interface SheetDto {
  id: string
  name: string
  position: number
  rowCount: number
  columnCount: number
  frozenRows: number
  frozenCols: number
  columnWidths: Record<string, number>
  rowHeights: Record<string, number>
  merges: CellRange[]
  validations: DropdownRule[]
  filter: SheetFilter | null
  revision: number
  structureVersion: number
  version: number
}

export interface BatchResult {
  revision: number
  structureVersion: number
  rowCount: number
  columnCount: number
  cells: { row: number; col: number; version: number }[]
  replayed?: boolean
  /** Too many cells changed to list; the client should reload its viewport. */
  resync?: boolean
}
