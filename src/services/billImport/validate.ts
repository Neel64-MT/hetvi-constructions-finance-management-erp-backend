import {
  parsePositiveAmount,
  parseSheet1Date,
} from '../common/import/excelCells.js'
import { computeBill, netFromInclusiveTotal } from '../bill/computeBill.js'
import { round2 } from '../../shared/finance/money.js'
import {
  buildPartyBillNoDateIndex,
  mapRawToBillRegister,
  resolveImportBillNumber,
  sanitizeBillNumber,
  type PartyBillNoDateIndex,
} from './mapping.js'
import {
  bumpUnresolvedAgency,
  resolvePartyResolution,
  isPartyMasterResolved,
  type VendorLookupMaps,
} from './agencyResolve.js'
import { resolveSite, type SiteLookupMaps } from './siteResolve.js'
import type { ImportRawRow, UnresolvedAgencyAlias, ValidatedBillImportRow } from './types.js'
import { DEFAULT_BILL_GST_PERCENT } from './types.js'

export type BillRowOutcome =
  | { kind: 'skip'; excelRow: number; reason: string; raw: Record<string, string> }
  | {
      kind: 'fail'
      excelRow: number
      reason: string
      field?: string
      raw: Record<string, string>
    }
  /** Party and/or Site name has no master match — job pauses for mapping. */
  | {
      kind: 'needsMasters'
      partyName: string
      siteName: string
      excelRow: number
      raw: Record<string, string>
    }
  | { kind: 'ok'; value: ValidatedBillImportRow }

function parsePercent(raw: string): number | null {
  const v = raw.trim().replace(/%/g, '')
  if (!v) return 0
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) return null
  return n
}

export function checkFileDuplicateBillKeys(
  rows: Array<{ partyName: string; billNoRaw: string; dateRaw: string; excelRow: number }>,
): string | null {
  const seen = new Map<string, number>()
  for (const row of rows) {
    const billNoRaw = row.billNoRaw.trim()
    if (!billNoRaw) continue
    const date = parseSheet1Date(row.dateRaw)
    if (!date) continue
    const base = sanitizeBillNumber(row.partyName, billNoRaw)
    const key = `${row.partyName.trim().toLowerCase()}|${base.toLowerCase()}|${date}`
    if (seen.has(key)) {
      return `Duplicate Bill No "${billNoRaw}" for party "${row.partyName}" on ${date} at rows ${seen.get(key)} and ${row.excelRow}`
    }
    seen.set(key, row.excelRow)
  }
  return null
}

export function buildBillImportPartyBillNoIndex(
  rows: Array<{ partyName: string; billNoRaw: string; dateRaw: string }>,
): PartyBillNoDateIndex {
  return buildPartyBillNoDateIndex(rows, parseSheet1Date)
}

export type ClassifyBillRowInput = {
  raw: ImportRawRow
  vendorMaps: VendorLookupMaps
  siteMaps: SiteLookupMaps
  existingBillNumbers: Set<string>
  unresolvedVendors: Map<string, UnresolvedAgencyAlias>
  unresolvedSites: Map<string, UnresolvedAgencyAlias>
  partyBillNoIndex: PartyBillNoDateIndex
}

export function classifyBillRegisterRow(input: ClassifyBillRowInput): BillRowOutcome {
  const {
    raw,
    vendorMaps: maps,
    siteMaps,
    existingBillNumbers,
    unresolvedVendors: unresolved,
    unresolvedSites,
    partyBillNoIndex,
  } = input
  const mapped = mapRawToBillRegister(raw)

  const date = parseSheet1Date(mapped.dateRaw)
  if (!date) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Invalid Date',
      field: 'date',
      raw: raw.cells,
    }
  }
  mapped.date = date
  mapped.billNumber = resolveImportBillNumber(
    mapped.partyName,
    mapped.billNoRaw,
    date,
    partyBillNoIndex,
  )

  if (!mapped.partyName) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Party is required',
      field: 'party',
      raw: raw.cells,
    }
  }

  if (!mapped.billNoRaw) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Bill No is required',
      field: 'billNo',
      raw: raw.cells,
    }
  }

  if (!mapped.siteName) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Site is required',
      field: 'site',
      raw: raw.cells,
    }
  }

  const totalAmount = parsePositiveAmount(mapped.totalRaw)
  if (totalAmount == null) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Total amount is required and must be positive',
      field: 'total',
      raw: raw.cells,
    }
  }
  mapped.totalAmount = totalAmount

  const commissionPercent = parsePercent(mapped.commissionPercentRaw)
  if (commissionPercent === null) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: 'Invalid commission %',
      field: 'commissionPercent',
      raw: raw.cells,
    }
  }
  mapped.commissionPercent = commissionPercent ?? 0

  // Collect both party and site gaps in one pass so the map popup shows everything.
  const party = resolvePartyResolution(mapped.partyName, maps)
  const site = resolveSite(mapped.siteName, siteMaps)
  if (!isPartyMasterResolved(mapped.partyName, maps) || !site) {
    if (!isPartyMasterResolved(mapped.partyName, maps)) bumpUnresolvedAgency(unresolved, mapped.partyName, raw.excelRow)
    if (!site) bumpUnresolvedAgency(unresolvedSites, mapped.siteName, raw.excelRow)
    return {
      kind: 'needsMasters',
      partyName: mapped.partyName,
      siteName: mapped.siteName,
      excelRow: raw.excelRow,
      raw: raw.cells,
    }
  }
  // Store the master's spelling so site reports group correctly.
  mapped.siteName = site.name

  const billKey = mapped.billNumber.trim().toLowerCase()
  if (existingBillNumbers.has(billKey)) {
    return {
      kind: 'fail',
      excelRow: raw.excelRow,
      reason: `Bill number "${mapped.billNumber}" already exists`,
      field: 'billNo',
      raw: raw.cells,
    }
  }

  const gstPercent = DEFAULT_BILL_GST_PERCENT
  const netAmount = netFromInclusiveTotal(totalAmount, gstPercent)
  const math = computeBill({
    netAmount,
    gstPercent,
    commissionPercent: mapped.commissionPercent,
    tdsPercent: 0,
  })

  if (mapped.paidRaw.trim()) {
    const paid = parsePositiveAmount(mapped.paidRaw)
    if (paid == null) {
      return {
        kind: 'fail',
        excelRow: raw.excelRow,
        reason: 'Invalid Paid amount',
        field: 'paid',
        raw: raw.cells,
      }
    }
    mapped.paidAmount = paid
    mapped.paymentDate = mapped.paymentDateRaw.trim()
      ? parseSheet1Date(mapped.paymentDateRaw)
      : date
  }

  if (mapped.receivedRaw.trim()) {
    const received = parsePositiveAmount(mapped.receivedRaw)
    if (received == null) {
      return {
        kind: 'fail',
        excelRow: raw.excelRow,
        reason: 'Invalid Received amount',
        field: 'received',
        raw: raw.cells,
      }
    }
    mapped.receivedAmount = received
    mapped.receiveDate = mapped.receiveDateRaw.trim()
      ? parseSheet1Date(mapped.receiveDateRaw)
      : mapped.paymentDate ?? date
    if (mapped.receiveDateRaw.trim() && !mapped.receiveDate) {
      return {
        kind: 'fail',
        excelRow: raw.excelRow,
        reason: 'Invalid Receive Date',
        field: 'receiveDate',
        raw: raw.cells,
      }
    }
  }

  return {
    kind: 'ok',
    value: {
      ...mapped,
      vendorId: party.vendorId ?? '',
      agencyId: party.agencyId ?? '',
      siteId: site.id,
      districtId: null,
      netAmount: round2(netAmount),
      gstPercent,
      math,
    },
  }
}
