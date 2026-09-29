import type { Prisma } from '@prisma/client'
import ExcelJS from 'exceljs'
import type { Request } from 'express'
import { prisma } from '../../config/database.js'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { excelSheetRepository } from '../../repositories/excelSheet.repository.js'
import { spreadsheetCellRepository as cellRepo } from '../../repositories/spreadsheetCell.repository.js'
import { logCommonAudit } from '../../shared/audit/auditCommon.js'
import { ValidationAppError } from '../../shared/exceptions/AppError.js'
import { parseA1, parseRange, type CellRange } from '../../shared/spreadsheet/address.js'
import { isSafeFormula, MAX_FORMULA_LENGTH } from '../../shared/spreadsheet/formula/index.js'
import {
  rangeArea,
  rangesOverlap,
  SHEET_RULE_LIMITS as R,
  type DropdownOption,
  type DropdownRule,
  type SheetFilter,
} from '../../shared/spreadsheet/sheetRules.js'
import { logActivity } from '../common/activity/activityLog.service.js'
import { fileUploadService, type UploadedFileInput } from '../common/fileUpload.service.js'
import { scanUploadedBuffer } from '../common/virusScan.js'
import { currentUserId } from './access.service.js'
import { SPREADSHEET_LIMITS as L } from './limits.js'
import { uniqueSheetName } from './sheet.service.js'
import type { CellColumns, CellWrite } from './types.js'
import { filterFromElement, readAutoFilters } from './xlsxAutoFilter.js'
import { formatFromExcelCell } from './xlsxStyle.js'

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const XLS_MIME = 'application/vnd.ms-excel'

export interface ParsedSheet {
  name: string
  rowCount: number
  columnCount: number
  frozenRows: number
  frozenCols: number
  columnWidths: Record<string, number>
  rowHeights: Record<string, number>
  merges: CellRange[]
  validations: DropdownRule[]
  filter: SheetFilter | null
  cells: CellWrite[]
}

type ValueCols = Omit<CellColumns, 'format'>

const NONE: ValueCols = {
  valueType: null,
  textValue: null,
  numberValue: null,
  boolValue: null,
  dateValue: null,
  formula: null,
}

function invalid(message: string, field = 'file'): ValidationAppError {
  return new ValidationAppError(message, [{ field, message }])
}

function text(v: string): ValueCols {
  return v === '' ? NONE : { ...NONE, valueType: 'text', textValue: v.slice(0, L.MAX_TEXT_LENGTH) }
}

/** Converts a primitive / formula-result value to typed columns. */
function primitiveToColumns(v: unknown): ValueCols {
  if (v === null || v === undefined) return NONE
  if (typeof v === 'number') return Number.isFinite(v) ? { ...NONE, valueType: 'number', numberValue: v } : NONE
  if (typeof v === 'string') return text(v)
  if (typeof v === 'boolean') return { ...NONE, valueType: 'boolean', boolValue: v }
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? NONE : { ...NONE, valueType: 'date', dateValue: v }
  if (typeof v === 'object' && v && 'error' in v) {
    return { ...NONE, valueType: 'error', textValue: String((v as { error: unknown }).error).slice(0, 16) }
  }
  return NONE
}

/**
 * Typed value of an exceljs cell. Only allow-listed formulas are kept as formulas;
 * anything else (external links, DDE, unknown functions) falls back to its cached result.
 */
export function cellToColumns(cell: ExcelJS.Cell): ValueCols {
  const v = cell.value as unknown
  if (v === null || v === undefined) return NONE
  if (typeof v !== 'object' || v instanceof Date) return primitiveToColumns(v)
  const obj = v as Record<string, unknown>
  if ('formula' in obj || 'sharedFormula' in obj) {
    let f: string | undefined
    try {
      f = cell.formula
    } catch {
      f = undefined
    }
    const formula = f ? `=${f}` : ''
    if (formula && formula.length <= MAX_FORMULA_LENGTH && isSafeFormula(formula)) {
      return { ...NONE, valueType: 'formula', formula }
    }
    return primitiveToColumns(obj.result)
  }
  if (Array.isArray(obj.richText)) {
    return text((obj.richText as { text?: unknown }[]).map((r) => String(r.text ?? '')).join(''))
  }
  if ('text' in obj) {
    const t = obj.text
    if (typeof t === 'string') return text(t)
    if (t && typeof t === 'object' && Array.isArray((t as { richText?: unknown }).richText)) {
      return text(((t as { richText: { text?: unknown }[] }).richText).map((r) => String(r.text ?? '')).join(''))
    }
    return NONE
  }
  return primitiveToColumns(v)
}

const replaceControlChars = (s: string, replacement: string) =>
  Array.from(s, (ch) => {
    const code = ch.charCodeAt(0)
    return code < 0x20 || code === 0x7f ? replacement : ch
  }).join('')

function sanitizeSheetName(raw: string, taken: Set<string>): string {
  let name = replaceControlChars(raw, '_').replace(/[:\\/?*[\]]/g, '_').replace(/^'+|'+$/g, '').trim()
  if (!name) name = 'Sheet'
  const unique = uniqueSheetName(name.slice(0, L.MAX_SHEET_NAME), taken)
  taken.add(unique.toLowerCase())
  return unique
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** Parses a workbook buffer into sheets/cells, enforcing all module limits. */
export async function parseWorkbook(buffer: Buffer): Promise<ParsedSheet[]> {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer)
  } catch {
    throw invalid('The file is not a valid Excel workbook or it is corrupted')
  }
  // "Very hidden" sheets (e.g. dropdown option lists) cannot be shown in Excel either; lists referring to them still resolve.
  const visible = wb.worksheets.filter((ws) => ws.state !== 'veryHidden')
  const worksheets = visible.length > 0 ? visible : wb.worksheets
  if (worksheets.length === 0) throw invalid('The workbook does not contain any sheets')
  if (worksheets.length > L.MAX_SHEETS) throw invalid(`The workbook has more than ${L.MAX_SHEETS} sheets`)

  const taken = new Set<string>()
  let totalCells = 0
  const out: ParsedSheet[] = []
  for (const ws of worksheets) {
    const name = sanitizeSheetName(ws.name, taken)
    const cells: CellWrite[] = []
    const rowHeights: Record<string, number> = {}
    let maxRow = -1
    let maxCol = -1
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const r = rowNumber - 1
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        // Covered cells of a merged block report the master's value; only the master holds data.
        if (cell.type === ExcelJS.ValueType.Merge) return
        const c = colNumber - 1
        const value = cellToColumns(cell)
        if (value.valueType === null) return
        if (r >= L.MAX_ROWS || c >= L.MAX_COLS) {
          throw invalid(`Sheet "${ws.name}" exceeds ${L.MAX_ROWS} rows or ${L.MAX_COLS} columns`)
        }
        totalCells++
        if (totalCells > L.IMPORT_MAX_CELLS) {
          throw invalid(`The workbook has more than ${L.IMPORT_MAX_CELLS.toLocaleString()} non-empty cells`)
        }
        cells.push({ rowIndex: r, colIndex: c, ...value, format: formatFromExcelCell(cell) })
        if (r > maxRow) maxRow = r
        if (c > maxCol) maxCol = c
      })
      if (row.height && r < L.MAX_ROWS) {
        rowHeights[String(r)] = clamp(Math.round((row.height * 4) / 3), L.MIN_ROW_HEIGHT, L.MAX_ROW_HEIGHT)
      }
    })
    const columnWidths: Record<string, number> = {}
    const cols = (ws.columns ?? []) as Partial<ExcelJS.Column>[]
    cols.slice(0, L.MAX_COLS).forEach((col, idx) => {
      if (typeof col?.width === 'number' && col.width > 0) {
        columnWidths[String(idx)] = clamp(Math.round(col.width * 7 + 5), L.MIN_COLUMN_WIDTH, L.MAX_COLUMN_WIDTH)
      }
    })
    const view = ws.views?.[0] as { state?: string; xSplit?: number; ySplit?: number } | undefined
    const frozenRows = view?.state === 'frozen' ? clamp(view.ySplit ?? 0, 0, 100) : 0
    const frozenCols = view?.state === 'frozen' ? clamp(view.xSplit ?? 0, 0, 26) : 0
    const merges = readWorksheetMerges(ws, frozenRows, frozenCols)
    for (const m of merges) {
      if (m.r2 > maxRow) maxRow = m.r2
      if (m.c2 > maxCol) maxCol = m.c2
    }
    const rowCount = clamp(Math.max(L.DEFAULT_ROWS, maxRow + 1), 1, L.MAX_ROWS)
    const columnCount = clamp(Math.max(L.DEFAULT_COLS, maxCol + 1), 1, L.MAX_COLS)
    out.push({
      name,
      rowCount,
      columnCount,
      frozenRows,
      frozenCols,
      columnWidths,
      rowHeights,
      merges,
      validations: readWorksheetDropdowns(wb, ws, rowCount, columnCount),
      filter: null,
      cells,
    })
  }
  const filters = await readAutoFilters(buffer, new Set(worksheets.map((ws) => ws.name)))
  worksheets.forEach((ws, i) => {
    const el = filters.get(ws.name)
    if (el) out[i].filter = filterFromElement(el, out[i].rowCount, out[i].columnCount)
  })
  return out
}

/** Merged ranges of a worksheet that fit the module limits (overlapping or pane-straddling ones are dropped). */
export function readWorksheetMerges(ws: ExcelJS.Worksheet, frozenRows: number, frozenCols: number): CellRange[] {
  const raw = (ws as unknown as { _merges?: Record<string, { top: number; left: number; bottom: number; right: number }> })._merges
  const out: CellRange[] = []
  for (const m of Object.values(raw ?? {})) {
    if (!m || out.length >= R.MAX_MERGES) continue
    const r: CellRange = { r1: m.top - 1, c1: m.left - 1, r2: m.bottom - 1, c2: m.right - 1 }
    if (r.r1 < 0 || r.c1 < 0 || r.r2 >= L.MAX_ROWS || r.c2 >= L.MAX_COLS) continue
    const area = rangeArea(r)
    if (area < 2 || area > R.MAX_MERGE_CELLS) continue
    if ((frozenRows > 0 && r.r1 < frozenRows && r.r2 >= frozenRows) || (frozenCols > 0 && r.c1 < frozenCols && r.c2 >= frozenCols)) continue
    if (out.some((o) => rangesOverlap(o, r))) continue
    out.push(r)
  }
  return out
}

type ExcelListValidation = {
  type?: string
  formulae?: unknown[]
  showErrorMessage?: boolean
  errorStyle?: string
}

/** Max cells with a validation entry inspected per sheet (exceljs expands ranges per cell). */
const IMPORT_MAX_DROPDOWN_CELLS = 200_000
/** Max cells read when a list refers to a range of cells. */
const LIST_RANGE_MAX_CELLS = 1_000

function uniqueOptions(values: string[]): DropdownOption[] {
  const seen = new Set<string>()
  const out: DropdownOption[] = []
  for (const raw of values) {
    const value = replaceControlChars(raw, ' ').trim().slice(0, R.MAX_OPTION_LENGTH)
    if (!value || seen.has(value.toLowerCase())) continue
    seen.add(value.toLowerCase())
    out.push({ value })
    if (out.length >= R.MAX_OPTIONS) break
  }
  return out
}

/** Options of an Excel list formula: an inline list ("a,b") or a cell range (Sheet!$A$1:$A$9). */
export function listOptionsFromFormula(formula: string, wb: ExcelJS.Workbook, ws: ExcelJS.Worksheet): DropdownOption[] {
  const f = formula.trim().replace(/^=/, '')
  if (f.length >= 2 && f.startsWith('"') && f.endsWith('"')) {
    return uniqueOptions(f.slice(1, -1).replace(/""/g, '"').split(','))
  }
  const m = /^(?:'((?:[^']|'')+)'|([^'!]+))!(.+)$/.exec(f)
  const sheetName = m ? (m[1]?.replace(/''/g, "'") ?? m[2]) : null
  const target = sheetName ? wb.getWorksheet(sheetName) : ws
  const range = parseRange((m ? m[3] : f).replace(/\$/g, ''))
  if (!target || !range || rangeArea(range) > LIST_RANGE_MAX_CELLS) return []
  const values: string[] = []
  for (let r = range.r1; r <= range.r2; r++) {
    for (let c = range.c1; c <= range.c2; c++) {
      const cell = target.getCell(r + 1, c + 1)
      const cols = cellToColumns(cell)
      if (cols.valueType === 'text') values.push(cols.textValue ?? '')
      else if (cols.valueType === 'number') values.push(String(cols.numberValue))
      else if (cols.valueType === 'boolean') values.push(cols.boolValue ? 'TRUE' : 'FALSE')
    }
  }
  return uniqueOptions(values)
}

/** Groups cells into rectangles: horizontal runs per row, stacked when consecutive rows share a run. */
export function cellsToRanges(cells: { row: number; col: number }[]): CellRange[] {
  const sorted = [...cells].sort((a, b) => a.row - b.row || a.col - b.col)
  const runs: CellRange[] = []
  for (const cell of sorted) {
    const last = runs[runs.length - 1]
    if (last && last.r1 === cell.row && last.c2 === cell.col - 1) last.c2 = cell.col
    else if (!last || last.r1 !== cell.row || last.c2 < cell.col) runs.push({ r1: cell.row, c1: cell.col, r2: cell.row, c2: cell.col })
  }
  const open = new Map<string, CellRange>()
  const out: CellRange[] = []
  for (const run of runs) {
    const k = `${run.c1}:${run.c2}`
    const prev = open.get(k)
    if (prev && prev.r2 === run.r1 - 1) {
      prev.r2 = run.r1
    } else {
      const next = { ...run }
      open.set(k, next)
      out.push(next)
    }
  }
  return out
}

/** List validations of a worksheet as dropdown rules, clipped to the imported sheet size. */
export function readWorksheetDropdowns(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  rowCount: number,
  columnCount: number,
): DropdownRule[] {
  const model = (ws as unknown as { dataValidations?: { model?: Record<string, ExcelListValidation | undefined> } })
    .dataValidations?.model
  if (!model) return []
  const groups = new Map<ExcelListValidation, { row: number; col: number }[]>()
  let inspected = 0
  for (const [address, dv] of Object.entries(model)) {
    if (!dv || dv.type !== 'list' || !dv.formulae?.length) continue
    if (++inspected > IMPORT_MAX_DROPDOWN_CELLS) break
    const a = parseA1(address)
    if (!a || a.row >= rowCount || a.col >= columnCount) continue
    const list = groups.get(dv)
    if (list) list.push(a)
    else groups.set(dv, [a])
  }
  const rules: DropdownRule[] = []
  for (const [dv, cells] of groups) {
    const options = listOptionsFromFormula(String(dv.formulae![0] ?? ''), wb, ws)
    if (options.length === 0) continue
    const strict = dv.showErrorMessage === true && (dv.errorStyle ?? 'stop') === 'stop'
    for (const range of cellsToRanges(cells)) {
      if (rules.length >= R.MAX_RULES) return rules
      rules.push({ id: `xl${rules.length + 1}`, range, type: 'list', options, strict })
    }
  }
  return rules
}

function nameFromFile(originalName: string): string {
  const base = replaceControlChars(originalName.replace(/\.[^.]+$/, ''), '').trim()
  return (base || 'Imported spreadsheet').slice(0, L.MAX_SPREADSHEET_NAME)
}

export class SpreadsheetImportService {
  /** Creates a new spreadsheet from an uploaded .xlsx file. Returns the new spreadsheet id. */
  async import(req: Request, file: UploadedFileInput | undefined): Promise<string> {
    const userId = currentUserId(req)
    if (!file) throw invalid('File is required')
    if (file.mimetype === XLS_MIME || /\.xls$/i.test(file.originalname)) {
      throw invalid('Legacy .xls files are not supported. Please save the file as .xlsx and try again.')
    }
    fileUploadService.validateFile(file, new Set([XLSX_MIME]))
    await scanUploadedBuffer(file.buffer, {
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
    })

    const sheets = await parseWorkbook(file.buffer)
    const name = nameFromFile(file.originalname)
    const id = await prisma.$transaction(
      async (tx) => {
        const s = await excelSheetRepository.createSpreadsheet(tx, { name, ownerId: userId })
        for (let i = 0; i < sheets.length; i++) {
          const p = sheets[i]
          const hasCells = p.cells.length > 0
          const sheet = await tx.spreadsheetSheet.create({
            data: {
              spreadsheetId: s.id,
              name: p.name,
              position: i,
              rowCount: p.rowCount,
              columnCount: p.columnCount,
              frozenRows: p.frozenRows,
              frozenCols: p.frozenCols,
              columnWidths: p.columnWidths,
              rowHeights: p.rowHeights,
              merges: p.merges as unknown as Prisma.InputJsonValue,
              validations: p.validations as unknown as Prisma.InputJsonValue,
              ...(p.filter ? { filter: p.filter as unknown as Prisma.InputJsonValue } : {}),
              revision: hasCells ? 1 : 0,
            },
            select: { id: true },
          })
          if (hasCells) await cellRepo.upsertMany(tx, sheet.id, p.cells, 1, userId)
        }
        return s.id
      },
      { timeout: 180_000, maxWait: 10_000 },
    )

    const cellCount = sheets.reduce((n, s) => n + s.cells.length, 0)
    await logCommonAudit(req, AuditAction.SPREADSHEETS_IMPORT, 'spreadsheet', id, {
      filename: file.originalname.slice(0, 255),
      sizeBytes: file.size,
      sheetCount: sheets.length,
      cellCount,
    })
    await logActivity({
      req,
      category: 'user',
      action: AuditAction.SPREADSHEETS_IMPORT,
      module: 'spreadsheets',
      resourceType: 'spreadsheet',
      resourceId: id,
      message: `Imported "${name}" (${sheets.length} sheet(s), ${cellCount} cells)`,
    })
    return id
  }
}

export const spreadsheetImportService = new SpreadsheetImportService()
