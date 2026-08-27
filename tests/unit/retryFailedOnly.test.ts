import { describe, expect, it } from 'vitest'
import {
  filterRowsByExcelRow,
  keptProgressForFailedOnlyRetry,
  mergeRetryFields,
  parseRetryExcelRows,
  parseRetryMode,
  pickRetryFields,
  resolveFailedOnlyRetry,
  shouldUseFailedOnlyRetry,
  uniquePositiveInts,
  withRetryExcelRows,
  withoutRetryExcelRows,
} from '../../src/services/common/import/retryFailedOnly.js'

describe('uniquePositiveInts', () => {
  it('dedupes, drops invalid values, and sorts', () => {
    expect(uniquePositiveInts([167, 5, 5, 0, -1, '12', 12.5, null])).toEqual([5, 12, 167])
  })
})

describe('failed-only retry helpers', () => {
  it('parses retry Excel rows from payload first, then mapping', () => {
    expect(parseRetryExcelRows({ retryExcelRows: [5, 167] })).toEqual([5, 167])
    expect(
      parseRetryExcelRows({ retryExcelRows: [9] }, { retryExcelRows: [5, 167] }),
    ).toEqual([5, 167])
    expect(parseRetryExcelRows({ retryExcelRows: [] })).toBeNull()
    expect(parseRetryExcelRows({})).toBeNull()
  })

  it('resolves failed_only from mapping on resume (payload has no mode)', () => {
    const mapping = withRetryExcelRows({ headers: ['Date'] }, [5, 167])
    expect(parseRetryMode(mapping, { resume: true })).toBe('failed_only')
    expect(resolveFailedOnlyRetry(mapping, { resume: true })).toEqual({
      failedOnly: true,
      retryExcelRows: [5, 167],
    })
  })

  it('does not treat full retry as failed_only even if stale rows exist on mapping', () => {
    expect(
      resolveFailedOnlyRetry({ retryExcelRows: [5], retryMode: 'failed_only' }, { mode: 'full' }),
    ).toEqual({ failedOnly: false, retryExcelRows: null })
  })

  it('uses failed_only only for failed/partial jobs with that mode', () => {
    expect(shouldUseFailedOnlyRetry('partial', 'failed_only')).toBe(true)
    expect(shouldUseFailedOnlyRetry('failed', 'failed_only')).toBe(true)
    expect(shouldUseFailedOnlyRetry('cancelled', 'failed_only')).toBe(false)
    expect(shouldUseFailedOnlyRetry('partial', 'full')).toBe(false)
  })

  it('preserves retry fields across mapping pause writes and clears them on complete', () => {
    const stored = withRetryExcelRows({ vendorAliases: { a: '1' } }, [5, 167])
    expect(stored.retryExcelRows).toEqual([5, 167])
    expect(stored.retryMode).toBe('failed_only')

    const paused = mergeRetryFields(
      { headers: ['Date'], vendorAliases: { a: '1', b: '2' } },
      stored,
    )
    expect(pickRetryFields(paused)).toEqual({
      retryExcelRows: [5, 167],
      retryMode: 'failed_only',
    })
    expect(withoutRetryExcelRows(paused)).toEqual({
      headers: ['Date'],
      vendorAliases: { a: '1', b: '2' },
    })
  })

  it('filters workbook rows to the failed Excel set', () => {
    const rows = [{ excelRow: 4 }, { excelRow: 5 }, { excelRow: 167 }]
    expect(filterRowsByExcelRow(rows, [5, 167])).toEqual([{ excelRow: 5 }, { excelRow: 167 }])
    expect(filterRowsByExcelRow(rows, null)).toEqual(rows)
  })

  it('keeps progress as file total minus the retry set', () => {
    expect(
      keptProgressForFailedOnlyRetry({
        totalRows: 164,
        retryCount: 2,
        successCount: 162,
        skippedCount: 0,
      }),
    ).toEqual({ processedRows: 162 })
  })
})
