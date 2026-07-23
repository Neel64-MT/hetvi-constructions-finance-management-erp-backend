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
  errors: ImportRowError[]
  insertedIds?: string[]
  dryRun: boolean
}

export type ImportResourceHandler<T = Record<string, unknown>> = {
  resource: string
  schema: z.ZodType<T>
  /** Unique key for duplicate detection within the file and/or against DB */
  duplicateKey?: (row: T) => string
  /** Optional async check against existing DB records */
  findExistingKeys?: (keys: string[]) => Promise<Set<string>>
  /** Persist valid rows; called inside a transaction when dryRun=false */
  insertMany: (rows: T[], tx: Prisma.TransactionClient) => Promise<string[]>
}

const CHUNK_SIZE = 500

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
  // exceljs typings accept Buffer via any cast for load
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer)
  const sheet = workbook.worksheets[0]
  if (!sheet) return []
  const rows: Record<string, string>[] = []
  let headers: string[] = []
  sheet.eachRow((row, rowNumber) => {
    const values = (row.values as unknown[])
      .slice(1)
      .map((v) => (v == null ? '' : String(typeof v === 'object' && v !== null && 'text' in v ? (v as { text: string }).text : v).trim()))
    if (rowNumber === 1) {
      headers = values
      return
    }
    const obj: Record<string, string> = {}
    headers.forEach((h, i) => {
      if (h) obj[h] = values[i] ?? ''
    })
    rows.push(obj)
  })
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
    const seenKeys = new Set<string>()

    for (let i = 0; i < rawRows.length; i++) {
      const rowNumber = i + 2 // header is row 1
      const parsed = handler.schema.safeParse(rawRows[i])
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          errors.push({
            row: rowNumber,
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
          errors.push({ row: rowNumber, message: `Duplicate key in file: ${key}` })
          continue
        }
        seenKeys.add(key)
      }
      valid.push(row)
    }

    if (handler.duplicateKey && handler.findExistingKeys && valid.length) {
      const keys = valid.map((r) => handler.duplicateKey!(r))
      const existing = await handler.findExistingKeys(keys)
      const filtered: T[] = []
      for (let i = 0; i < valid.length; i++) {
        const key = keys[i]
        if (existing.has(key)) {
          errors.push({
            row: i + 2,
            message: `Duplicate already exists: ${key}`,
          })
        } else {
          filtered.push(valid[i])
        }
      }
      valid.length = 0
      valid.push(...filtered)
    }

    if (dryRun) {
      return {
        total: rawRows.length,
        success: valid.length,
        failed: rawRows.length - valid.length,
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
      failed: rawRows.length - insertedIds.length,
      errors,
      insertedIds,
      dryRun: false,
    }
  }
}

export const importService = new ImportService()
