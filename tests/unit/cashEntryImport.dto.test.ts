import { describe, expect, it } from 'vitest'
import { mapCashImportJobDto } from '../../src/services/cashEntryImport/jobDto.js'

describe('mapCashImportJobDto', () => {
  const base = {
    id: '11111111-1111-1111-1111-111111111111',
    resource: 'cash-entries',
    fileName: 'cash.xlsx',
    fileId: '22222222-2222-2222-2222-222222222222',
    bankId: null,
    logFileId: null,
    mapping: {},
    skipRules: {},
    unresolvedBanks: [],
    unresolvedMasters: {
      sites: [{ alias: 'TRF', rowCount: 1, sampleRows: [4] }],
      vendors: [],
      employees: [],
    },
    totalRows: 3,
    processedRows: 0,
    successCount: 0,
    failedCount: 0,
    skippedCount: 0,
    percent: 0,
    lastError: '1 master value(s) need mapping',
    createdById: null,
    startedAt: new Date(),
    completedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }

  it('flags needs_master_mapping for site resolve modal', () => {
    const dto = mapCashImportJobDto({
      ...base,
      status: 'needs_master_mapping',
    })
    expect(dto.needsMasterMapping).toBe(true)
    expect(dto.canResume).toBe(true)
    expect(dto.canCancel).toBe(true)
    expect(dto.unresolvedMasters.sites[0]?.alias).toBe('TRF')
  })
})
