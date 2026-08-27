import { normalizeHeaderKey, getCell } from '../common/import/excelCells.js'
import type { CashSheet1MappedRow, ImportRawRow } from './types.js'
import { SITE_HEADER_ALIASES } from './types.js'

const ALIASES: Record<keyof Omit<CashSheet1MappedRow, 'excelRow' | 'cells'>, string[]> = {
  srNo: ['sr.no', 'sr no', 'srno', 's.no'],
  dateRaw: ['date'],
  date: ['date'],
  chNo: ['ch no.', 'ch no', 'ch.no'],
  partyName: ['party name'],
  incomeRaw: ['income'],
  expenseRaw: ['expense'],
  particular: ['particular'],
  detailsT: ['details-t', 'details t', 'detail-t', 'balance details-t', 'balance details t'],
  contractor: ['contractor'],
  siteName: [...SITE_HEADER_ALIASES],
  rowType: ['type'],
  ref: ['ref'],
  paymentor: ['paymentor', 'paymentor'],
  capOp: ['cap/op', 'cap op', 'capex/opex'],
  bankType: ['bank type'],
}

function pick(cells: Record<string, string>, keys: string[]): string {
  const map = new Map<string, string>()
  for (const [k, v] of Object.entries(cells)) {
    map.set(normalizeHeaderKey(k), v)
  }
  for (const key of keys) {
    const nk = normalizeHeaderKey(key)
    if (map.has(nk)) {
      const value = String(map.get(nk) ?? '').trim()
      if (value) return value
    }
  }
  return ''
}

export function mapRawToCashSheet1(row: ImportRawRow): CashSheet1MappedRow {
  const c = row.cells
  return {
    excelRow: row.excelRow,
    srNo: pick(c, ALIASES.srNo),
    dateRaw: pick(c, ALIASES.dateRaw),
    date: '',
    chNo: pick(c, ALIASES.chNo),
    partyName: pick(c, ALIASES.partyName),
    incomeRaw: pick(c, ALIASES.incomeRaw),
    expenseRaw: pick(c, ALIASES.expenseRaw),
    particular: pick(c, ALIASES.particular),
    detailsT: pick(c, ALIASES.detailsT),
    contractor: pick(c, ALIASES.contractor),
    siteName: pick(c, ALIASES.siteName),
    rowType: pick(c, ALIASES.rowType),
    ref: pick(c, ALIASES.ref),
    paymentor: pick(c, ALIASES.paymentor),
    capOp: pick(c, ALIASES.capOp),
    bankType: pick(c, ALIASES.bankType),
    cells: c,
  }
}

export { getCell }
