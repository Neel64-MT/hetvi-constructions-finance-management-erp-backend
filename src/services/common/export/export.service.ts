import ExcelJS from 'exceljs'
import PDFDocument from 'pdfkit'

export type ExportColumn = {
  key: string
  header: string
  width?: number
}

export type ExportFormat = 'csv' | 'excel' | 'pdf'

export type ExportInput = {
  columns: ExportColumn[]
  rows: Record<string, unknown>[]
  format: ExportFormat
  filename?: string
  meta?: {
    title?: string
    generatedAt?: string
    filters?: Record<string, unknown>
  }
}

export type ExportResult = {
  buffer: Buffer
  contentType: string
  filename: string
  format: ExportFormat
  rowCount: number
}

const MAX_EXPORT_ROWS = 10_000

function cellValue(row: Record<string, unknown>, key: string): string {
  const value = row[key]
  if (value == null) return ''
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function neutralizeCsvFormula(value: string): string {
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`
  }
  return value
}

/** Exported for unit tests — formula injection defense. */
export function escapeCsv(value: string): string {
  const safe = neutralizeCsvFormula(value)
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`
  }
  return safe
}

function defaultFilename(format: ExportFormat, base?: string): string {
  const stamp = new Date().toISOString().slice(0, 10)
  const name = (base ?? 'export').replace(/[^\w.\-]+/g, '_')
  const ext = format === 'excel' ? 'xlsx' : format
  return `${name}-${stamp}.${ext}`
}

function toCsv(columns: ExportColumn[], rows: Record<string, unknown>[]): Buffer {
  const header = columns.map((c) => escapeCsv(c.header)).join(',')
  const lines = rows.map((row) => columns.map((c) => escapeCsv(cellValue(row, c.key))).join(','))
  return Buffer.from([header, ...lines].join('\n'), 'utf8')
}

async function toExcel(
  columns: ExportColumn[],
  rows: Record<string, unknown>[],
  meta?: ExportInput['meta'],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'FinERP'
  workbook.created = new Date()
  const sheet = workbook.addWorksheet(meta?.title?.slice(0, 31) || 'Export')
  sheet.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width ?? Math.max(12, c.header.length + 2),
  }))
  for (const row of rows) {
    const data: Record<string, string> = {}
    for (const col of columns) {
      data[col.key] = cellValue(row, col.key)
    }
    sheet.addRow(data)
  }
  sheet.getRow(1).font = { bold: true }
  const arrayBuffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(arrayBuffer)
}

async function toPdf(
  columns: ExportColumn[],
  rows: Record<string, unknown>[],
  meta?: ExportInput['meta'],
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4', layout: 'landscape' })
    const chunks: Buffer[] = []
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    doc.fontSize(14).text(meta?.title ?? 'Export', { underline: true })
    doc.moveDown(0.5)
    doc.fontSize(9).fillColor('#555')
    doc.text(`Generated: ${meta?.generatedAt ?? new Date().toISOString()}`)
    doc.text(`Rows: ${rows.length}`)
    doc.moveDown()
    doc.fillColor('#000').fontSize(8)

    const colWidth = Math.max(60, Math.floor(740 / Math.max(columns.length, 1)))
    const startX = 40
    let y = doc.y
    columns.forEach((col, i) => {
      doc.font('Helvetica-Bold').text(col.header, startX + i * colWidth, y, {
        width: colWidth - 4,
        continued: false,
      })
    })
    y += 16
    doc.font('Helvetica')

    for (const row of rows.slice(0, 500)) {
      if (y > 520) {
        doc.addPage()
        y = 40
      }
      columns.forEach((col, i) => {
        doc.text(cellValue(row, col.key).slice(0, 40), startX + i * colWidth, y, {
          width: colWidth - 4,
        })
      })
      y += 14
    }

    if (rows.length > 500) {
      doc.moveDown()
      doc.text(`… ${rows.length - 500} additional rows omitted in PDF preview`)
    }
    doc.end()
  })
}

export class ExportService {
  readonly maxRows = MAX_EXPORT_ROWS

  async export(input: ExportInput): Promise<ExportResult> {
    if (!input.columns?.length) {
      throw new Error('Export columns are required')
    }
    const rows = input.rows.slice(0, this.maxRows)
    const format = input.format
    let buffer: Buffer
    let contentType: string

    if (format === 'csv') {
      buffer = toCsv(input.columns, rows)
      contentType = 'text/csv; charset=utf-8'
    } else if (format === 'excel') {
      buffer = await toExcel(input.columns, rows, input.meta)
      contentType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    } else {
      buffer = await toPdf(input.columns, rows, input.meta)
      contentType = 'application/pdf'
    }

    return {
      buffer,
      contentType,
      filename: defaultFilename(format, input.filename),
      format,
      rowCount: rows.length,
    }
  }

  /** Convenience for JSON API responses (e.g. finance list ?export=csv). */
  async exportBase64(input: ExportInput) {
    const result = await this.export(input)
    return {
      export: true as const,
      format: result.format,
      filename: result.filename,
      contentType: result.contentType,
      rowCount: result.rowCount,
      contentBase64: result.buffer.toString('base64'),
    }
  }
}

export const exportService = new ExportService()
