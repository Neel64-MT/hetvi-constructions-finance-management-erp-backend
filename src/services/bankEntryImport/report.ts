import ExcelJS from 'exceljs'
import type { ImportJobRow } from '@prisma/client'

export type LogSuccessRow = {
  excelRow: number
  srNo?: string
  date?: string
  party?: string
  amount?: number
  operation?: string
  bankType?: string
  bankId?: string
  entryId?: string
}

export type LogFailRow = {
  excelRow: number
  srNo?: string
  status: 'failed' | 'skipped'
  reason: string
}

/**
 * One workbook with Success + Failed sheets (table format).
 * Failed sheet includes Excel row number and failure/skip reason.
 */
export async function buildCombinedImportLog(opts: {
  success: LogSuccessRow[]
  failed: LogFailRow[]
}): Promise<{ buffer: Buffer; contentType: string; filename: string }> {
  const workbook = new ExcelJS.Workbook()

  const summary = workbook.addWorksheet('Summary')
  summary.columns = [
    { header: 'Metric', key: 'metric', width: 24 },
    { header: 'Count', key: 'count', width: 12 },
  ]
  const failedOnly = opts.failed.filter((r) => r.status === 'failed').length
  const skippedOnly = opts.failed.filter((r) => r.status === 'skipped').length
  summary.addRow({ metric: 'Success', count: opts.success.length })
  summary.addRow({ metric: 'Failed', count: failedOnly })
  summary.addRow({ metric: 'Skipped', count: skippedOnly })
  summary.addRow({
    metric: 'Total rows in log',
    count: opts.success.length + opts.failed.length,
  })

  const ok = workbook.addWorksheet('Success')
  ok.columns = [
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Excel Row', key: 'excelRow', width: 12 },
    { header: 'Sr.No', key: 'srNo', width: 10 },
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Party Name', key: 'party', width: 28 },
    { header: 'Amount', key: 'amount', width: 12 },
    { header: 'Operation', key: 'operation', width: 12 },
    { header: 'Bank Type', key: 'bankType', width: 14 },
    { header: 'Bank Id', key: 'bankId', width: 36 },
    { header: 'Entry Id', key: 'entryId', width: 36 },
  ]
  for (const r of opts.success) {
    ok.addRow({
      status: 'Success',
      excelRow: r.excelRow,
      srNo: r.srNo ?? '',
      date: r.date ?? '',
      party: r.party ?? '',
      amount: r.amount ?? '',
      operation: r.operation ?? '',
      bankType: r.bankType ?? '',
      bankId: r.bankId ?? '',
      entryId: r.entryId ?? '',
    })
  }

  const fail = workbook.addWorksheet('Failed')
  fail.columns = [
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Excel Row', key: 'excelRow', width: 12 },
    { header: 'Sr.No', key: 'srNo', width: 10 },
    { header: 'Reason', key: 'reason', width: 70 },
  ]
  for (const r of opts.failed) {
    fail.addRow({
      status: r.status === 'skipped' ? 'Skipped' : 'Failed',
      excelRow: r.excelRow,
      srNo: r.srNo ?? '',
      reason: r.reason,
    })
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer()
  return {
    buffer: Buffer.from(arrayBuffer),
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: 'bank-entry-import-log.xlsx',
  }
}

/** Rebuild combined log from persisted job rows when stored log file is missing. */
export async function buildCombinedImportLogFromRows(rows: ImportJobRow[]) {
  const success: LogSuccessRow[] = []
  const failed: LogFailRow[] = []
  for (const r of rows) {
    if (r.status === 'success') {
      const raw = (r.raw ?? {}) as Record<string, unknown>
      success.push({
        excelRow: r.excelRow,
        srNo: String(raw['Sr.No'] ?? raw.srNo ?? ''),
        date: String(raw.Date ?? raw.date ?? ''),
        party: String(raw['Party Name'] ?? raw.party ?? ''),
        amount:
          typeof raw.amount === 'number'
            ? raw.amount
            : Number(raw.Income || raw.Expense || raw.amount) || undefined,
        operation: String(raw.operation ?? ''),
        bankType: String(raw['Bank Type'] ?? raw.bankType ?? ''),
        bankId: undefined,
        entryId: r.createdEntryId ?? undefined,
      })
    } else {
      failed.push({
        excelRow: r.excelRow,
        srNo: String(((r.raw ?? {}) as Record<string, unknown>)['Sr.No'] ?? ''),
        status: r.status === 'skipped' ? 'skipped' : 'failed',
        reason: r.reason ?? '',
      })
    }
  }
  return buildCombinedImportLog({ success, failed })
}

/** @deprecated prefer buildCombinedImportLog / buildCombinedImportLogFromRows */
export async function buildErrorReportBuffer(rows: ImportJobRow[]) {
  return buildCombinedImportLogFromRows(rows)
}
