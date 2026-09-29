import ExcelJS from 'exceljs'
import type { Request } from 'express'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { excelSheetRepository } from '../../repositories/excelSheet.repository.js'
import { spreadsheetCellRepository as cellRepo } from '../../repositories/spreadsheetCell.repository.js'
import { logCommonAudit } from '../../shared/audit/auditCommon.js'
import { ValidationAppError } from '../../shared/exceptions/AppError.js'
import {
  dateToSerial,
  FormulaEvaluator,
  isError,
  isSafeFormula,
  type Scalar,
  type Value,
} from '../../shared/spreadsheet/formula/index.js'
import { columnToLetters, rangeToA1, type CellRange } from '../../shared/spreadsheet/address.js'
import {
  rangeArea,
  readFilter,
  readMerges,
  readRules,
  type DropdownOption,
  type DropdownRule,
} from '../../shared/spreadsheet/sheetRules.js'
import { logActivity } from '../common/activity/activityLog.service.js'
import { spreadsheetAccessService } from './access.service.js'
import { SPREADSHEET_LIMITS as L } from './limits.js'
import type { StoredCell } from './types.js'
import { applyFormatToExcelCell } from './xlsxStyle.js'

const EXCEL_ERRORS = new Set(['#N/A', '#REF!', '#NAME?', '#DIV/0!', '#NULL!', '#VALUE!', '#NUM!'])

function scalarOf(c: StoredCell): Scalar {
  switch (c.valueType) {
    case 'number':
      return c.numberValue
    case 'boolean':
      return c.boolValue
    case 'date':
      return c.dateValue ? dateToSerial(c.dateValue) : null
    case 'text':
    case 'error':
      return c.textValue
    default:
      return null
  }
}

function errorValue(code: string): ExcelJS.CellErrorValue | string {
  return EXCEL_ERRORS.has(code) ? { error: code as ExcelJS.CellErrorValue['error'] } : code
}

function formulaResult(v: Value): ExcelJS.CellFormulaValue['result'] {
  return isError(v) ? errorValue(v.code) : (v ?? undefined)
}

/** exceljs value for a stored cell. Formulas outside our allow-list are written as plain text. */
export function toExcelValue(c: StoredCell, evaluator: FormulaEvaluator): ExcelJS.CellValue {
  switch (c.valueType) {
    case 'text':
      return c.textValue ?? ''
    case 'number':
      return c.numberValue
    case 'boolean':
      return c.boolValue
    case 'date':
      return c.dateValue
    case 'error':
      return errorValue(c.textValue ?? '#N/A')
    case 'formula': {
      const f = c.formula ?? ''
      if (!isSafeFormula(f)) return f
      return { formula: f.slice(1), result: formulaResult(evaluator.getValue(c.rowIndex, c.colIndex)) }
    }
    default:
      return null
  }
}

/** Merged cells written per sheet; beyond this, remaining merges are skipped to bound memory. */
const EXPORT_MAX_MERGED_CELLS = 500_000
/** Cells given a data-validation entry per sheet (exceljs stores validations per cell). */
const EXPORT_MAX_DROPDOWN_CELLS = 200_000
/** Excel's limit for an inline list ("a,b,c") in a validation formula. */
const INLINE_LIST_MAX = 255

export function writeMerges(ws: ExcelJS.Worksheet, merges: CellRange[]): void {
  let budget = EXPORT_MAX_MERGED_CELLS
  for (const m of merges) {
    budget -= rangeArea(m)
    if (budget < 0) break
    try {
      ws.mergeCells(m.r1 + 1, m.c1 + 1, m.r2 + 1, m.c2 + 1)
    } catch {
      // Overlapping merges are rejected when saved; skip defensively.
    }
  }
}

/** Inline Excel list literal, or null when the options cannot be expressed inline. */
export function inlineListFormula(options: DropdownOption[]): string | null {
  if (options.some((o) => o.value.includes(','))) return null
  const formula = `"${options.map((o) => o.value.replace(/"/g, '""')).join(',')}"`
  return formula.length <= INLINE_LIST_MAX ? formula : null
}

/** Hidden worksheet holding option lists that are too long (or contain commas) for an inline list. */
export class DropdownListSheet {
  readonly name: string
  private columns: string[][] = []

  constructor(taken: string[]) {
    const lower = new Set(taken.map((n) => n.toLowerCase()))
    let name = 'Dropdown lists'
    for (let n = 2; lower.has(name.toLowerCase()); n++) name = `Dropdown lists (${n})`
    this.name = name
  }

  /** Stores the options and returns an absolute reference to them. */
  reference(options: DropdownOption[]): string {
    this.columns.push(options.map((o) => o.value))
    const col = columnToLetters(this.columns.length - 1)
    return `'${this.name.replace(/'/g, "''")}'!$${col}$1:$${col}$${options.length}`
  }

  flush(wb: ExcelJS.Workbook): void {
    if (this.columns.length === 0) return
    const ws = wb.addWorksheet(this.name, { state: 'veryHidden' })
    this.columns.forEach((values, c) => values.forEach((v, r) => (ws.getCell(r + 1, c + 1).value = v)))
  }
}

export function writeDropdowns(
  ws: ExcelJS.Worksheet,
  rules: DropdownRule[],
  sheet: { rowCount: number; columnCount: number },
  lists: DropdownListSheet,
): void {
  let budget = EXPORT_MAX_DROPDOWN_CELLS
  for (const rule of rules) {
    if (rule.options.length === 0) continue
    const r2 = Math.min(rule.range.r2, sheet.rowCount - 1)
    const c2 = Math.min(rule.range.c2, sheet.columnCount - 1)
    if (r2 < rule.range.r1 || c2 < rule.range.c1) continue
    const validation: ExcelJS.DataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [inlineListFormula(rule.options) ?? lists.reference(rule.options)],
      showErrorMessage: true,
      errorStyle: rule.strict ? 'stop' : 'warning',
      errorTitle: 'Invalid value',
      error: 'Choose a value from the dropdown list.',
    }
    for (let r = rule.range.r1; r <= r2; r++) {
      for (let c = rule.range.c1; c <= c2; c++) {
        if (--budget < 0) return
        ws.getCell(r + 1, c + 1).dataValidation = validation
      }
    }
  }
}

function safeFilename(name: string): string {
  const base = name.replace(/[^\w.\- ()]+/g, '_').trim().slice(0, 150) || 'spreadsheet'
  return `${base}.xlsx`
}

export class SpreadsheetExportService {
  async export(req: Request, spreadsheetId: string) {
    const ctx = await spreadsheetAccessService.require(req, spreadsheetId, 'viewer')
    const sheets = await excelSheetRepository.listSheets(spreadsheetId)
    const total = await cellRepo.countForSheets(sheets.map((s) => s.id))
    if (total > L.EXPORT_MAX_CELLS) {
      throw new ValidationAppError('Spreadsheet is too large to export', [
        { field: 'id', message: `Export supports up to ${L.EXPORT_MAX_CELLS.toLocaleString()} cells` },
      ])
    }

    const wb = new ExcelJS.Workbook()
    wb.creator = 'HCL FinERP'
    wb.created = new Date()
    const lists = new DropdownListSheet(sheets.map((s) => s.name))
    for (const sheet of sheets) {
      const ws = wb.addWorksheet(sheet.name, {
        views:
          sheet.frozenRows || sheet.frozenCols
            ? [{ state: 'frozen', xSplit: sheet.frozenCols, ySplit: sheet.frozenRows }]
            : undefined,
      })
      const cells = new Map<string, StoredCell>()
      for await (const chunk of cellRepo.iterateSheet(sheet.id)) {
        for (const c of chunk) cells.set(`${c.rowIndex}:${c.colIndex}`, c)
      }
      const evaluator = new FormulaEvaluator((row, col) => {
        const c = cells.get(`${row}:${col}`)
        if (!c) return undefined
        return { value: scalarOf(c), formula: c.valueType === 'formula' ? c.formula : null }
      })
      for (const [k, px] of Object.entries((sheet.columnWidths ?? {}) as Record<string, number>)) {
        ws.getColumn(Number(k) + 1).width = Math.max(1, Math.round(((px - 5) / 7) * 100) / 100)
      }
      for (const [k, px] of Object.entries((sheet.rowHeights ?? {}) as Record<string, number>)) {
        ws.getRow(Number(k) + 1).height = Math.round(px * 0.75 * 100) / 100
      }
      for (const c of cells.values()) {
        const xc = ws.getCell(c.rowIndex + 1, c.colIndex + 1)
        xc.value = toExcelValue(c, evaluator)
        applyFormatToExcelCell(xc, c.format)
      }
      writeMerges(ws, readMerges(sheet.merges))
      writeDropdowns(ws, readRules(sheet.validations), sheet, lists)
      const filter = readFilter(sheet.filter)
      // exceljs writes only the range; criteria are not exported.
      if (filter) ws.autoFilter = rangeToA1(filter.range)
    }
    lists.flush(wb)

    const buffer = Buffer.from(await wb.xlsx.writeBuffer())
    const filename = safeFilename(ctx.spreadsheet.name)
    await logCommonAudit(req, AuditAction.SPREADSHEETS_EXPORT, 'spreadsheet', spreadsheetId, {
      format: 'xlsx',
      sheetCount: sheets.length,
      cellCount: total,
    })
    await logActivity({
      req,
      category: 'user',
      action: AuditAction.SPREADSHEETS_EXPORT,
      module: 'spreadsheets',
      resourceType: 'spreadsheet',
      resourceId: spreadsheetId,
      message: `Exported spreadsheet "${ctx.spreadsheet.name}"`,
    })
    return {
      buffer,
      filename,
      displayName: ctx.spreadsheet.name,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }
  }
}

export const spreadsheetExportService = new SpreadsheetExportService()
