import ExcelJS from 'exceljs'

export type BillLogSuccessRow = {
  excelRow: number
  party?: string
  billNumber?: string
  date?: string
  total?: number
  billId?: string
}

export type BillLogFailRow = {
  excelRow: number
  status: 'failed' | 'skipped'
  reason: string
  field?: string
  party?: string
  billNo?: string
  site?: string
  date?: string
  total?: string
}

/** Pull identifying Bill Register cells from import row `raw` JSON. */
export function identifyBillImportRaw(raw: unknown): {
  party?: string
  billNo?: string
  site?: string
  date?: string
  total?: string
} {
  if (!raw || typeof raw !== 'object') return {}
  const o = raw as Record<string, unknown>
  const str = (key: string): string | undefined => {
    const v = o[key]
    if (v == null) return undefined
    const s = String(v).trim()
    return s || undefined
  }
  return {
    party: str('party'),
    billNo: str('billNo'),
    site: str('site'),
    date: str('date'),
    total: str('total'),
  }
}

export async function buildBillCombinedImportLog(opts: {
  success: BillLogSuccessRow[]
  failed: BillLogFailRow[]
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

  const ok = workbook.addWorksheet('Success')
  ok.columns = [
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Excel Row', key: 'excelRow', width: 12 },
    { header: 'Party', key: 'party', width: 20 },
    { header: 'Bill No', key: 'billNumber', width: 16 },
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Total', key: 'total', width: 14 },
    { header: 'Bill Id', key: 'billId', width: 36 },
  ]
  for (const r of opts.success) {
    ok.addRow({
      status: 'Success',
      excelRow: r.excelRow,
      party: r.party ?? '',
      billNumber: r.billNumber ?? '',
      date: r.date ?? '',
      total: r.total ?? '',
      billId: r.billId ?? '',
    })
  }

  const fail = workbook.addWorksheet('Failed')
  fail.columns = [
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Excel Row', key: 'excelRow', width: 12 },
    { header: 'Party', key: 'party', width: 18 },
    { header: 'Bill No', key: 'billNo', width: 14 },
    { header: 'Site', key: 'site', width: 18 },
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Total', key: 'total', width: 12 },
    { header: 'Field', key: 'field', width: 14 },
    { header: 'Reason', key: 'reason', width: 70 },
  ]
  for (const r of opts.failed) {
    fail.addRow({
      status: r.status === 'skipped' ? 'Skipped' : 'Failed',
      excelRow: r.excelRow,
      party: r.party ?? '',
      billNo: r.billNo ?? '',
      site: r.site ?? '',
      date: r.date ?? '',
      total: r.total ?? '',
      field: r.field ?? '',
      reason: r.reason,
    })
  }

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer())
  return {
    buffer,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename: 'bill-import-log.xlsx',
  }
}
