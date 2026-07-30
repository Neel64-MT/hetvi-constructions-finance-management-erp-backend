import ExcelJS from 'exceljs'
import { env } from '../../config/env.js'
import { ValidationAppError } from '../../shared/exceptions/AppError.js'
import {
  isSummaryTotalRow,
  normalizeHeaderKey,
} from '../common/import/excelCells.js'
import {
  BILL_REGISTER_COLUMNS,
  type BillRegisterColumn,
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

const HEADER_ALIASES: Record<BillRegisterColumn, string[]> = {
  date: ['date'],
  party: ['party'],
  ref: ['ref'],
  site: ['site'],
  billNo: ['bill no', 'bill no.', 'billno'],
  item: ['item'],
  purchase: ['purchase'],
  gst: ['gst'],
  total: ['total'],
  commissionPercent: ['%', 'percent', 'commission %', 'commission%'],
  commission: ['commission'],
  receivable: ['receivable'],
  paymentDate: ['payment date', 'pay date'],
  paid: ['paid'],
  received: ['received'],
  receiveDate: ['re date', 'receive date', 'received date'],
  pending: ['pending'],
}

function detectHeaderRow(sheet: ExcelJS.Worksheet): { rowIndex: number; indices: Map<BillRegisterColumn, number> } | null {
  const maxScan = Math.min(12, sheet.actualRowCount || sheet.rowCount || 0)
  for (let r = 1; r <= maxScan; r++) {
    const row = sheet.getRow(r)
    const headers: string[] = []
    const maxCol = Math.max(sheet.actualColumnCount || 0, 17)
    for (let c = 1; c <= maxCol; c++) {
      headers.push(normalizeHeaderKey(cellToString(row.getCell(c).value)))
    }

    const dateCols: number[] = []
    headers.forEach((h, i) => {
      if (h === 'date') dateCols.push(i + 1)
    })
    if (!dateCols.length) continue

    const indices = new Map<BillRegisterColumn, number>()
    for (const [key, aliases] of Object.entries(HEADER_ALIASES) as Array<[BillRegisterColumn, string[]]>) {
      if (key === 'paymentDate') {
        const secondDate = dateCols[1]
        if (secondDate) indices.set(key, secondDate)
        continue
      }
      if (key === 'date') {
        indices.set(key, dateCols[0]!)
        continue
      }
      for (let c = 0; c < headers.length; c++) {
        if (aliases.includes(headers[c]!)) {
          indices.set(key, c + 1)
          break
        }
      }
    }

    const required: BillRegisterColumn[] = ['date', 'party', 'billNo', 'total']
    if (required.every((k) => indices.has(k))) {
      return { rowIndex: r, indices }
    }
  }
  return null
}

/**
 * Read Bill Register Sheet1: skip title/summary rows, detect header row, carry forward Party.
 */
export async function readBillRegisterWorkbook(buffer: Buffer): Promise<{
  sheetName: string
  headerRow: number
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

  const detected = detectHeaderRow(sheet)
  if (!detected) {
    throw new ValidationAppError('Sheet1 headers do not match Bill Register format', [
      {
        field: 'file',
        message: 'Required columns: Date, Party, Bill No, Total',
      },
    ])
  }

  const { rowIndex: headerRow, indices } = detected
  const maxCol = Math.max(...[...indices.values()], 17)
  const rows: ImportRawRow[] = []
  const lastRow = sheet.actualRowCount || sheet.rowCount || 0
  let lastParty = ''

  for (let r = headerRow + 1; r <= lastRow; r++) {
    const row = sheet.getRow(r)
    const values: string[] = []
    for (let c = 1; c <= maxCol; c++) {
      values.push(cellToString(row.getCell(c).value))
    }
    if (isEmptyRow(values)) continue
    if (isSummaryTotalRow(values)) continue

    const cells: Record<string, string> = {}
    for (const col of BILL_REGISTER_COLUMNS) {
      const idx = indices.get(col)
      cells[col] = idx ? (values[idx - 1] ?? '') : ''
    }

    const partyCell = cells.party?.trim()
    if (partyCell) {
      lastParty = partyCell
    } else if (lastParty) {
      cells.party = lastParty
    }

    if (!cells.date && !cells.billNo && !cells.total) continue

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

  return { sheetName: sheet.name, headerRow, rows }
}
