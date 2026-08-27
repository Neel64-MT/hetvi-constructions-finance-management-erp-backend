/** Shared failed-only import retry: persist Excel row numbers and filter the next run. */

export const RETRY_EXCEL_ROWS_KEY = 'retryExcelRows'
export const RETRY_MODE_KEY = 'retryMode'

export function uniquePositiveInts(values: unknown[]): number[] {
  const nums = values
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n > 0)
  return [...new Set(nums)].sort((a, b) => a - b)
}

export function parseRetryExcelRows(
  mapping: unknown,
  payload?: Record<string, unknown>,
): number[] | null {
  const fromPayload = payload?.[RETRY_EXCEL_ROWS_KEY]
  const fromMapping = mappingRecord(mapping)?.[RETRY_EXCEL_ROWS_KEY]
  const raw = fromPayload ?? fromMapping
  if (!Array.isArray(raw) || raw.length === 0) return null
  const nums = uniquePositiveInts(raw)
  return nums.length ? nums : null
}

export function parseRetryMode(
  mapping: unknown,
  payload?: Record<string, unknown>,
): string | undefined {
  if (typeof payload?.mode === 'string' && payload.mode) return payload.mode
  const fromMapping = mappingRecord(mapping)?.[RETRY_MODE_KEY]
  return typeof fromMapping === 'string' ? fromMapping : undefined
}

export function resolveFailedOnlyRetry(
  mapping: unknown,
  payload?: Record<string, unknown>,
): { failedOnly: boolean; retryExcelRows: number[] | null } {
  const retryExcelRows = parseRetryExcelRows(mapping, payload)
  const failedOnly = parseRetryMode(mapping, payload) === 'failed_only' && retryExcelRows != null
  return { failedOnly, retryExcelRows: failedOnly ? retryExcelRows : null }
}

export function shouldUseFailedOnlyRetry(
  status: string,
  mode: 'failed_only' | 'full',
): boolean {
  return mode === 'failed_only' && (status === 'failed' || status === 'partial')
}

export function withRetryExcelRows(mapping: unknown, excelRows: number[]): Record<string, unknown> {
  const base = mappingRecord(mapping) ?? {}
  return { ...base, [RETRY_EXCEL_ROWS_KEY]: excelRows, [RETRY_MODE_KEY]: 'failed_only' }
}

export function withoutRetryExcelRows(mapping: unknown): Record<string, unknown> {
  const base = { ...(mappingRecord(mapping) ?? {}) }
  delete base[RETRY_EXCEL_ROWS_KEY]
  delete base[RETRY_MODE_KEY]
  return base
}

export function pickRetryFields(mapping: unknown): Record<string, unknown> {
  const rows = parseRetryExcelRows(mapping)
  if (!rows) return {}
  return { [RETRY_EXCEL_ROWS_KEY]: rows, [RETRY_MODE_KEY]: 'failed_only' }
}

export function mergeRetryFields(
  mappingObj: Record<string, unknown>,
  existingMapping: unknown,
): Record<string, unknown> {
  return { ...mappingObj, ...pickRetryFields(existingMapping) }
}

export function filterRowsByExcelRow<T extends { excelRow: number }>(
  rows: T[],
  excelRows: number[] | null,
): T[] {
  if (!excelRows) return rows
  const set = new Set(excelRows)
  return rows.filter((r) => set.has(r.excelRow))
}

export function keptProgressForFailedOnlyRetry(opts: {
  totalRows: number
  retryCount: number
  successCount: number
  skippedCount: number
}): { processedRows: number } {
  if (opts.totalRows > 0) {
    return { processedRows: Math.max(0, opts.totalRows - opts.retryCount) }
  }
  return { processedRows: opts.successCount + opts.skippedCount }
}

function mappingRecord(mapping: unknown): Record<string, unknown> | null {
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) return null
  return mapping as Record<string, unknown>
}
