import { describe, expect, it } from 'vitest'
import { mapImportJobDto } from '../../src/services/bankEntryImport/jobDto.js'

const base = {
  id: '11111111-1111-1111-1111-111111111111',
  resource: 'bank-entries',
  fileName: 'bank.xlsx',
  fileId: '22222222-2222-2222-2222-222222222222',
  bankId: null as string | null,
  logFileId: null as string | null,
  mapping: {},
  skipRules: {},
  unresolvedBanks: [] as unknown[],
  totalRows: 100,
  processedRows: 40,
  successCount: 30,
  failedCount: 5,
  skippedCount: 5,
  percent: 40,
  lastError: null as string | null,
  createdById: null as string | null,
  startedAt: new Date('2026-01-01T00:00:00.000Z'),
  completedAt: null as Date | null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
}

describe('mapImportJobDto', () => {
  it('exposes FE contract fields and capability flags', () => {
    const dto = mapImportJobDto({
      ...base,
      status: 'processing',
      file: { id: base.fileId, originalName: 'bank.xlsx' },
      bank: null,
    })

    expect(dto.jobId).toBe(base.id)
    expect(dto.bankId).toBeNull()
    expect(dto.successCount).toBe(30)
    expect(dto.canCancel).toBe(true)
    expect(dto.canRetry).toBe(false)
    expect(dto.canResume).toBe(false)
    expect(dto.needsBankMapping).toBe(false)
    expect(dto.errorReportAvailable).toBe(false)
  })

  it('flags needs_bank_mapping for resume flow', () => {
    const dto = mapImportJobDto({
      ...base,
      status: 'needs_bank_mapping',
      unresolvedBanks: [{ alias: 'Kotak-X', rowCount: 2, sampleRows: [4, 5] }],
      lastError: '1 Bank Type value(s) need mapping',
      failedCount: 0,
      skippedCount: 1,
      successCount: 0,
    })
    expect(dto.needsBankMapping).toBe(true)
    expect(dto.canResume).toBe(true)
    expect(dto.canCancel).toBe(true)
    expect(dto.canRetry).toBe(false)
  })

  it('flags needs_master_mapping for party mapping resume', () => {
    const dto = mapImportJobDto({
      ...base,
      status: 'needs_master_mapping',
      mapping: {
        unresolvedVendors: [{ alias: 'Heer Construction', rowCount: 2, sampleRows: [8, 9] }],
      },
      lastError: '1 Party Name(s) need mapping',
      failedCount: 0,
      skippedCount: 1,
      successCount: 0,
    })
    expect(dto.needsVendorMapping).toBe(true)
    expect(dto.canResume).toBe(true)
    expect(dto.canCancel).toBe(true)
    expect(dto.unresolvedVendors).toHaveLength(1)
  })

  it('flags needs_category_mapping for expense category resume', () => {
    const dto = mapImportJobDto({
      ...base,
      status: 'needs_category_mapping',
      mapping: {
        unresolvedCategories: [{ alias: 'Office Expense', rowCount: 3, sampleRows: [4, 5, 6] }],
        unresolvedSubCategories: [
          {
            particularAlias: 'Office Expense',
            alias: 'Electricity',
            rowCount: 2,
            sampleRows: [4, 5],
          },
        ],
      },
      lastError: '2 category value(s) need mapping',
      failedCount: 0,
      skippedCount: 0,
      successCount: 0,
    })
    expect(dto.needsCategoryMapping).toBe(true)
    expect(dto.canResume).toBe(true)
    expect(dto.canCancel).toBe(true)
    expect(dto.unresolvedCategories).toHaveLength(1)
    expect(dto.unresolvedSubCategories).toHaveLength(1)
  })

  it('marks retry/error report on terminal partial', () => {
    const dto = mapImportJobDto({
      ...base,
      status: 'partial',
      totalRows: 10,
      processedRows: 10,
      successCount: 7,
      failedCount: 2,
      skippedCount: 1,
      percent: 100,
      lastError: 'Completed with some failed rows',
      startedAt: new Date(),
      completedAt: new Date(),
      logFileId: '44444444-4444-4444-4444-444444444444',
    })
    expect(dto.canCancel).toBe(false)
    expect(dto.canRetry).toBe(true)
    expect(dto.errorReportAvailable).toBe(true)
  })
})
