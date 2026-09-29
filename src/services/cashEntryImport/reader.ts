import ExcelJS from 'exceljs'
import { env } from '../../config/env.js'
import { ValidationAppError } from '../../shared/exceptions/AppError.js'
import {
  CASH_SHEET1_HEADERS,
  SHEET1_HEADER_ROW,
  SITE_HEADER_ALIASES,
  type ImportRawRow,
} from './types.js'

function cellToString(value: unknown): string {
  if (value == null || value === '') return ''
  if (value instanceof Date) {
    const y = value.getUTCFullYear()
    const m = String(value.getUTCMonth() + 1).padStart(2, '0')
    const d = String(value.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  if (typeof value === 'object' && value !== null) {
    if ('richText' in value) {
      return ((value as { richText: Array<{ text: string }> }).richText || [])
        .map((t) => t.text)
        .join('')
        .trim()
    }
    if ('text' in value) return String((value as { text: string }).text ?? '').trim()
    if ('result' in value) {
      const r = (value as { result: unknown }).result
      return r == null ? '' : String(r).trim()
    }
  }
  return String(value).trim()
}

function isEmptyRow(values: string[]): boolean {
  return values.every((v) => !v)
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, ' ')
}

const HEADER_ALIASES: Record<string, string[]> = {
  'site name': [...SITE_HEADER_ALIASES],
  'details-t': ['details-t', 'details t', 'detail-t', 'balance details-t', 'balance details t'],
}

function headerPresent(expected: string, found: string[]): boolean {
  const key = normalizeHeader(expected)
  const aliases = HEADER_ALIASES[key] ?? [key]
  const foundSet = found.filter(Boolean)
  return aliases.some((alias) => foundSet.includes(alias))
}

/**
 * Read Cash Payment Register Sheet1: skip rows 1–2, headers on row 3.
 * Accepts "Site" or "Site Name" for the site column.
 */
export async function readCashSheet1Workbook(buffer: Buffer): Promise<{
  sheetName: string
  headers: string[]
  rows: ImportRawRow[]
}> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer)
  const sheet = workbook.worksheets[0]
  if (!sheet) {
    throw new ValidationAppError('Excel has no sheets', [
      { field: 'file', message: 'At least one worksheet is required' },
    ])
  }

  const headerRow = sheet.getRow(SHEET1_HEADER_ROW)
  const headers: string[] = []
  for (let c = 1; c <= Math.max(sheet.actualColumnCount || 0, CASH_SHEET1_HEADERS.length); c++) {
    headers.push(cellToString(headerRow.getCell(c).value))
  }
  while (headers.length && !headers[headers.length - 1]) headers.pop()

  if (!headers.some((h) => h.length > 0)) {
    throw new ValidationAppError('Missing header row', [
      { field: 'file', message: `Row ${SHEET1_HEADER_ROW} must contain column headers` },
    ])
  }

  const found = headers.map((h) => normalizeHeader(h))
  // Type is preferred but optional for older Cash templates without a Type column.
  const missing = CASH_SHEET1_HEADERS.filter(
    (expected) => expected !== 'Type' && !headerPresent(expected, found),
  )
  if (missing.length) {
    throw new ValidationAppError('Sheet1 headers do not match Cash Payment Register format', [
      {
        field: 'file',
        message: `Missing columns: ${missing.join(', ')}`,
      },
    ])
  }

  const rows: ImportRawRow[] = []
  const lastRow = sheet.actualRowCount || sheet.rowCount || 0
  for (let r = SHEET1_HEADER_ROW + 1; r <= lastRow; r++) {
    const row = sheet.getRow(r)
    const values: string[] = []
    for (let c = 1; c <= headers.length; c++) {
      values.push(cellToString(row.getCell(c).value))
    }
    if (isEmptyRow(values)) continue
    const cells: Record<string, string> = {}
    headers.forEach((h, i) => {
      if (h) cells[h] = values[i] ?? ''
    })
    rows.push({ excelRow: r, cells })
  }

  if (rows.length === 0) {
    throw new ValidationAppError('Excel has no data rows', [
      { field: 'file', message: 'No data rows found after header' },
    ])
  }

  if (rows.length > env.IMPORT_ENTRY_MAX_ROWS) {
    throw new ValidationAppError('Import exceeds maximum row limit', [
      {
        field: 'file',
        message: `Maximum ${env.IMPORT_ENTRY_MAX_ROWS} data rows allowed`,
      },
    ])
  }

  return { sheetName: sheet.name, headers, rows }
}
