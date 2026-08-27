import type { ImportJobRow } from '@prisma/client'
import { buildBillCombinedImportLog, identifyBillImportRaw } from './report.js'

export function persistedRowsToBillLogs(rows: ImportJobRow[]) {
  const success = rows
    .filter((r) => r.status === 'success')
    .map((r) => {
      const id = identifyBillImportRaw(r.raw)
      return {
        excelRow: r.excelRow,
        party: id.party,
        billNumber: id.billNo,
        date: id.date,
        total: id.total ? Number(id.total) : undefined,
        billId: r.createdEntryId ?? undefined,
      }
    })
  const failed = rows
    .filter((r) => r.status !== 'success')
    .map((r) => {
      const id = identifyBillImportRaw(r.raw)
      return {
        excelRow: r.excelRow,
        status: r.status === 'skipped' ? ('skipped' as const) : ('failed' as const),
        reason: r.reason ?? '',
        field: r.field ?? undefined,
        party: id.party,
        billNo: id.billNo,
        site: id.site,
        date: id.date,
        total: id.total,
      }
    })
  return { success, failed }
}

export async function buildBillCombinedImportLogFromRows(rows: ImportJobRow[]) {
  return buildBillCombinedImportLog(persistedRowsToBillLogs(rows))
}
