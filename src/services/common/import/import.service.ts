import ExcelJS from 'exceljs'
import type { Prisma } from '@prisma/client'
import type { z } from 'zod'
import { env } from '../../../config/env.js'
import { prisma } from '../../../database/prisma.client.js'
import { ValidationAppError } from '../../../shared/exceptions/AppError.js'

export type ImportRowError = {
  row: number
  field?: string
  message: string
}

export type ImportResult = {
  total: number
  success: number
  failed: number
  skipped?: number
  errors: ImportRowError[]
  insertedIds?: string[]
  dryRun: boolean
}

export type ImportResourceHandler<T = Record<string, unknown>> = {
  resource: string
  schema: z.ZodType<T>
  /** Map spreadsheet headers/cells before schema validation */
  normalizeRawRow?: (raw: Record<string, string>) => Record<string, string>
  /** Unique key for duplicate detection within the file and/or against DB */
  duplicateKey?: (row: T) => string
  /** Optional async check against existing DB records */
  findExistingKeys?: (keys: string[]) => Promise<Set<string>>
  /** When a DB duplicate is found: error (default) or skip silently */
  existingPolicy?: 'error' | 'skip'
  /** Resolve FKs / async validation after schema parse; rowNumbers are 1-based Excel rows */
  prepareRows?: (
    rows: T[],
    rowNumbers: number[],
  ) => Promise<{ rows: T[]; errors: ImportRowError[] }>
  /** Skip blank rows after normalizeRawRow (not counted as errors) */
  shouldSkipNormalized?: (normalized: Record<string, string>) => boolean
  /** Persist valid rows; called inside a transaction when dryRun=false */
  insertMany: (rows: T[], tx: Prisma.TransactionClient) => Promise<string[]>
}

const CHUNK_SIZE = 500

const KNOWN_HEADER_TOKENS = new Set([
  'party',
  'party name',
  'agency',
  'agency name',
  'vendor',
  'vendor name',
  'vendor / contractor name',
  'contractor',
  'contractor name',
  'name',
  'district',
  'district name',
  'site',
  'site name',
  'secondary site',
  'secondary site name',
  'reference site name',
  'main site',
  'main site name',
  'status',
])

function cellString(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'object' && v !== null && 'text' in v) {
    return String((v as { text: string }).text).trim()
  }
  return String(v).trim()
}

function scoreHeaderCandidate(values: string[]): number {
  return values.reduce(
    (n, v) => n + (KNOWN_HEADER_TOKENS.has(v.trim().toLowerCase()) ? 1 : 0),
    0,
  )
}

function isBlankValues(values: string[]): boolean {
  return values.every((v) => !v.trim())
}

function parseCsv(buffer: Buffer): Record<string, string>[] {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '')
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length < 2) return []
  const headers = splitCsvLine(lines[0]).map((h) => h.trim())
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line)
    const row: Record<string, string> = {}
    headers.forEach((h, i) => {
      row[h] = (cells[i] ?? '').trim()
    })
    return row
  })
}

function splitCsvLine(line: string): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        current += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      result.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  result.push(current)
  return result
}

async function parseExcel(buffer: Buffer): Promise<Record<string, string>[]> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer)
  const sheet = workbook.worksheets[0]
  if (!sheet) return []

  const scanned: { excelRow: number; values: string[] }[] = []
  sheet.eachRow((row, rowNumber) => {
    const values = (row.values as unknown[]).slice(1).map(cellString)
    scanned.push({ excelRow: rowNumber, values })
  })
  if (scanned.length === 0) return []

  let headerIdx = 0
  let bestScore = 0
  for (let i = 0; i < Math.min(scanned.length, 25); i++) {
    const score = scoreHeaderCandidate(scanned[i].values)
    if (score > bestScore) {
      bestScore = score
      headerIdx = i
    }
  }

  const headers = scanned[headerIdx].values
  const rows: Record<string, string>[] = []
  for (let i = headerIdx + 1; i < scanned.length; i++) {
    const { excelRow, values } = scanned[i]
    if (isBlankValues(values)) continue

    const obj: Record<string, string> = { __excelRow: String(excelRow) }
    headers.forEach((h, colIdx) => {
      if (h) obj[h] = values[colIdx] ?? ''
    })

    const hasData = Object.entries(obj).some(
      ([k, v]) => k !== '__excelRow' && String(v).trim().length > 0,
    )
    if (!hasData) continue

    rows.push(obj)
  }
  return rows
}

export async function parseSpreadsheetBuffer(
  buffer: Buffer,
  mimeType: string,
  originalName?: string,
): Promise<Record<string, string>[]> {
  const lower = (originalName ?? '').toLowerCase()
  const isCsv =
    mimeType.includes('csv') || lower.endsWith('.csv') || mimeType === 'text/plain'
  if (isCsv) return parseCsv(buffer)
  return parseExcel(buffer)
}

export class ImportService {
  async run<T>(
    handler: ImportResourceHandler<T>,
    rawRows: Record<string, string>[],
    options: { dryRun?: boolean } = {},
  ): Promise<ImportResult> {
    if (rawRows.length > env.IMPORT_MAX_ROWS) {
      throw new ValidationAppError('Import exceeds maximum row limit', [
        {
          field: 'file',
          message: `Maximum ${env.IMPORT_MAX_ROWS} data rows allowed`,
        },
      ])
    }

    const dryRun = Boolean(options.dryRun)
    const errors: ImportRowError[] = []
    const valid: T[] = []
    const validRowNumbers: number[] = []
    const seenKeys = new Set<string>()
    let skipped = 0

    for (let i = 0; i < rawRows.length; i++) {
      const excelRow = Number(rawRows[i].__excelRow) || i + 2
      const raw = handler.normalizeRawRow ? handler.normalizeRawRow(rawRows[i]) : rawRows[i]
      if (handler.shouldSkipNormalized?.(raw)) continue
      const parsed = handler.schema.safeParse(raw)
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          errors.push({
            row: excelRow,
            field: issue.path.join('.') || undefined,
            message: issue.message,
          })
        }
        continue
      }
      const row = parsed.data
      if (handler.duplicateKey) {
        const key = handler.duplicateKey(row)
        if (seenKeys.has(key)) {
          if (handler.existingPolicy === 'skip') {
            skipped += 1
          } else {
            errors.push({ row: excelRow, message: `Duplicate key in file: ${key}` })
          }
          continue
        }
        seenKeys.add(key)
      }
      valid.push(row)
      validRowNumbers.push(excelRow)
    }

    if (handler.duplicateKey && handler.findExistingKeys && valid.length) {
      const keys = valid.map((r) => handler.duplicateKey!(r))
      const existing = await handler.findExistingKeys(keys)
      const filtered: T[] = []
      const filteredRowNumbers: number[] = []
      const skipExisting = handler.existingPolicy === 'skip'
      for (let i = 0; i < valid.length; i++) {
        const key = keys[i]
        if (existing.has(key)) {
          if (skipExisting) {
            skipped += 1
          } else {
            errors.push({
              row: validRowNumbers[i],
              message: `Already exists: ${key}`,
            })
          }
        } else {
          filtered.push(valid[i])
          filteredRowNumbers.push(validRowNumbers[i])
        }
      }
      valid.length = 0
      valid.push(...filtered)
      validRowNumbers.length = 0
      validRowNumbers.push(...filteredRowNumbers)
    }

    if (handler.prepareRows && valid.length) {
      const prepared = await handler.prepareRows(valid, validRowNumbers)
      errors.push(...prepared.errors)
      valid.length = 0
      valid.push(...prepared.rows)
    }

    const failedCount = rawRows.length - valid.length - skipped

    if (dryRun) {
      return {
        total: rawRows.length,
        success: valid.length,
        failed: failedCount,
        skipped: skipped > 0 ? skipped : undefined,
        errors,
        dryRun: true,
      }
    }

    if (errors.length && valid.length === 0) {
      throw new ValidationAppError('Import validation failed', errors)
    }

    const insertedIds: string[] = []
    await prisma.$transaction(async (tx) => {
      for (let i = 0; i < valid.length; i += CHUNK_SIZE) {
        const chunk = valid.slice(i, i + CHUNK_SIZE)
        const ids = await handler.insertMany(chunk, tx)
        insertedIds.push(...ids)
      }
    })

    return {
      total: rawRows.length,
      success: insertedIds.length,
      failed: rawRows.length - insertedIds.length - skipped,
      skipped: skipped > 0 ? skipped : undefined,
      errors,
      insertedIds,
      dryRun: false,
    }
  }
}

export const importService = new ImportService()
