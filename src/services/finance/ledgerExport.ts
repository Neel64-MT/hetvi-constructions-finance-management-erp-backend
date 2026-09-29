import type { LedgerEntryDto } from '../../shared/finance/ledgerDto.js'
import type { ExportColumn } from '../common/export/export.service.js'
import { exportService } from '../common/export/export.service.js'

export const LEDGER_EXPORT_COLUMNS: ExportColumn[] = [
  { key: 'date', header: 'Date', width: 12 },
  { key: 'title', header: 'Title', width: 28 },
  { key: 'entryType', header: 'Type', width: 10 },
  { key: 'amount', header: 'Amount', width: 12 },
  { key: 'registerType', header: 'Register', width: 10 },
  { key: 'flowType', header: 'Flow', width: 10 },
  { key: 'bankName', header: 'Bank', width: 18 },
  { key: 'categoryName', header: 'Category', width: 18 },
  { key: 'subCategoryNames', header: 'Sub Categories', width: 24 },
  { key: 'agencyName', header: 'Agency', width: 18 },
  { key: 'districtName', header: 'District', width: 18 },
  { key: 'reference', header: 'Reference', width: 16 },
  { key: 'balanceAfter', header: 'Balance After', width: 14 },
]

export async function exportLedgerEntriesCsv(
  rows: LedgerEntryDto[],
  filename: string,
  title: string,
) {
  return exportService.exportBase64({
    columns: LEDGER_EXPORT_COLUMNS,
    rows: rows.map((r) => ({
      ...r,
      subCategoryNames: (r.subCategoryNames ?? []).join(', ') || r.subCategoryName || '',
    })) as unknown as Record<string, unknown>[],
    format: 'csv',
    filename,
    meta: { title, generatedAt: new Date().toISOString() },
  })
}
