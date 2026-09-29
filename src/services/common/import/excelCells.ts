export function normalizeHeaderKey(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function getCell(cells: Record<string, string>, ...aliases: string[]): string {
  const map = new Map(Object.entries(cells).map(([k, v]) => [normalizeHeaderKey(k), v]))
  for (const a of aliases) {
    if (map.has(normalizeHeaderKey(a))) return String(map.get(normalizeHeaderKey(a)) ?? '').trim()
  }
  return ''
}

/** Parse Excel/Sheet1 dates → YYYY-MM-DD */
export function parseSheet1Date(raw: string): string | null {
  const v = raw.trim()
  if (!v) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v

  const m = v.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})$/)
  if (m) {
    let year = Number(m[3])
    if (m[3].length === 2) year += year >= 70 ? 1900 : 2000
    const dd = m[1].padStart(2, '0')
    const mm = m[2].padStart(2, '0')
    const iso = `${year}-${mm}-${dd}`
    const d = new Date(`${iso}T00:00:00.000Z`)
    if (Number.isNaN(d.getTime())) return null
    return iso
  }

  const serial = Number(v)
  if (Number.isFinite(serial) && serial > 20000 && serial < 80000) {
    const epoch = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000
    return new Date(epoch).toISOString().slice(0, 10)
  }

  const parsed = new Date(v)
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10)
  return null
}

/** Blank or dash-only cells (Particular, Details-T, Site Name, etc.). */
export function isBlankPlaceholderCell(raw: string): boolean {
  const v = raw.trim()
  return !v || v === '-' || v === '—' || v === '–'
}

/** Trim; treat dash placeholders as empty string. */
export function normalizePlaceholderCell(raw: string): string {
  return isBlankPlaceholderCell(raw) ? '' : raw.trim()
}

/**
 * Excel Site Name values that are Type-column labels / placeholders, not real sites.
 * Skip map-masters for these (e.g. Investment, Loan from Bank/Cash registers).
 */
export function isNonSitePlaceholderName(raw: string): boolean {
  const v = normalizePlaceholderCell(raw).toLowerCase()
  if (!v) return true
  return (
    v === 'investment' ||
    v === 'loan' ||
    v === 'upad' ||
    v === 'upda' ||
    v === 'trf' ||
    v === 'secondary' ||
    v === 'site' ||
    v === 'investor'
  )
}

/** Blank, zero, or dash placeholders mean "no amount" on Sheet1 Income/Expense columns. */
export function isEmptyAmountCell(raw: string): boolean {
  const v = raw.trim()
  if (!v) return true
  if (v === '-' || v === '—' || v === '–') return true
  const cleaned = v.replace(/[₹,\s]/g, '').replace(/^\((.*)\)$/, '-$1')
  if (!cleaned || cleaned === '-') return true
  const n = Number(cleaned)
  if (Number.isFinite(n) && n === 0) return true
  return false
}

export function parsePositiveAmount(raw: string): number | null {
  if (isEmptyAmountCell(raw)) return null
  const cleaned = raw.replace(/[₹,\s]/g, '').replace(/^\((.*)\)$/, '-$1')
  if (!cleaned) return null
  const n = Number(cleaned)
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export function normalizeCapexOpex(raw: string): 'capex' | 'opex' | 'other' {
  const v = raw.trim().toLowerCase()
  if (!v || v === '-' || v === '—') return 'other'
  if (v === 'capex') return 'capex'
  if (v === 'opex') return 'opex'
  return 'other'
}

export function isCashWithdrawalRow(party: string, particular: string, details: string): boolean {
  const blob = `${party} ${particular} ${details}`.toLowerCase()
  return (
    blob.includes('cash w/d') ||
    blob.includes('cash withdrawal') ||
    blob.includes('cash wd')
  )
}

/** Skip Excel summary rows labelled "Total" with aggregate numbers (Bill/Bank/Cash registers). */
export function isSummaryTotalRow(values: string[]): boolean {
  const normalized = values.map((v) => v.trim().toLowerCase())
  const hasTotalLabel = normalized.some((v) => v === 'total')
  if (!hasTotalLabel) return false
  const hasValidDate = values.some((v) => parseSheet1Date(v) !== null)
  if (hasValidDate) return false
  const numericCount = values.filter((v) => {
    const n = parsePositiveAmount(v)
    return n != null && n >= 100
  }).length
  return numericCount >= 2
}
