import type { ImportRawRow, BillRegisterMappedRow } from './types.js'

export function sanitizeBillNumber(party: string, billNo: string): string {
  const raw = billNo.trim()
  if (!raw) return ''
  const partyCode = party.trim().replace(/\s+/g, '-')
  if (!partyCode) return raw
  if (raw.toLowerCase().startsWith(`${partyCode.toLowerCase()}-`)) return raw
  return `${partyCode}-${raw}`
}

/** party|baseBillNo -> distinct bill dates in this import file */
export type PartyBillNoDateIndex = Map<string, Set<string>>

export function buildPartyBillNoDateIndex(
  rows: Array<{ partyName: string; billNoRaw: string; dateRaw: string }>,
  parseDate: (raw: string) => string | null,
): PartyBillNoDateIndex {
  const index: PartyBillNoDateIndex = new Map()
  for (const row of rows) {
    const billNoRaw = row.billNoRaw.trim()
    if (!billNoRaw) continue
    const date = parseDate(row.dateRaw)
    if (!date) continue
    const base = sanitizeBillNumber(row.partyName, billNoRaw)
    const key = `${row.partyName.trim().toLowerCase()}|${base.toLowerCase()}`
    const dates = index.get(key) ?? new Set<string>()
    dates.add(date)
    index.set(key, dates)
  }
  return index
}

/** Same party + bill no on different dates → separate bills with date suffix. */
export function resolveImportBillNumber(
  partyName: string,
  billNoRaw: string,
  date: string,
  index: PartyBillNoDateIndex,
): string {
  const base = sanitizeBillNumber(partyName, billNoRaw)
  const key = `${partyName.trim().toLowerCase()}|${base.toLowerCase()}`
  const dates = index.get(key)
  if (dates && dates.size > 1) {
    return `${base}-${date}`
  }
  return base
}

export function mapRawToBillRegister(raw: ImportRawRow): BillRegisterMappedRow {
  const c = raw.cells
  const partyName = (c.party ?? '').trim()
  const billNoRaw = (c.billNo ?? '').trim()
  return {
    excelRow: raw.excelRow,
    dateRaw: c.date ?? '',
    date: '',
    partyName,
    reference: (c.ref ?? '').trim(),
    siteName: (c.site ?? '').trim(),
    billNoRaw,
    billNumber: sanitizeBillNumber(partyName, billNoRaw),
    itemName: (c.item ?? '').trim(),
    totalRaw: c.total ?? '',
    totalAmount: 0,
    commissionPercentRaw: c.commissionPercent ?? '',
    commissionPercent: 0,
    paymentDateRaw: c.paymentDate ?? '',
    paymentDate: null,
    paidRaw: c.paid ?? '',
    paidAmount: null,
    receivedRaw: c.received ?? '',
    receivedAmount: null,
    receiveDateRaw: c.receiveDate ?? '',
    receiveDate: null,
    cells: { ...c },
  }
}
