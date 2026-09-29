import { normalizeHeaderKey, getCell } from './sheet1Helpers.js'
import type { ImportRawRow, Sheet1MappedRow } from './types.js'

const ALIASES: Record<keyof Omit<Sheet1MappedRow, 'excelRow' | 'cells'>, string[]> = {
  srNo: ['sr.no', 'sr no', 'srno', 's.no'],
  dateRaw: ['date'],
  date: ['date'],
  chNo: ['ch no.', 'ch no', 'ch.no'],
  partyName: ['party name'],
  incomeRaw: ['income'],
  expenseRaw: ['expense'],
  particular: ['particular'],
  detailsT: ['details-t', 'details t', 'detail-t'],
  contractor: ['contractor'],
  siteName: ['site name'],
  rowType: ['type'],
  ref: ['ref'],
  paymentor: ['paymentor'],
  capOp: ['cap/op', 'cap op', 'capex/opex'],
  bankType: ['bank type'],
}

function pick(cells: Record<string, string>, keys: string[]): string {
  const map = new Map<string, string>()
  for (const [k, v] of Object.entries(cells)) {
    map.set(normalizeHeaderKey(k), v)
  }
  for (const key of keys) {
    const v = map.get(normalizeHeaderKey(key))
    if (v != null && String(v).trim() !== '') return String(v).trim()
    // also allow empty string return if key exists
    if (map.has(normalizeHeaderKey(key))) return String(map.get(normalizeHeaderKey(key)) ?? '').trim()
  }
  return ''
}

export function mapRawToSheet1(row: ImportRawRow): Sheet1MappedRow {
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
