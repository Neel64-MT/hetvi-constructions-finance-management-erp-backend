/**
 * A1-notation helpers. Rows and columns are 0-based internally ("A1" = row 0, col 0).
 * Keep in sync with frontend/src/lib/spreadsheet/address.ts.
 */

export interface CellAddress {
  row: number
  col: number
}

export interface CellRange {
  r1: number
  c1: number
  r2: number
  c2: number
}

/** Max column index supported by A1 parsing (XFD, Excel's limit). */
export const MAX_A1_COLUMN = 16_383
/** Max row index supported by A1 parsing (Excel's limit). */
export const MAX_A1_ROW = 1_048_575

export function columnToLetters(col: number): string {
  if (!Number.isInteger(col) || col < 0) throw new RangeError(`Invalid column index: ${col}`)
  let n = col + 1
  let out = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

/** Returns -1 when the input is not a valid column label. */
export function lettersToColumn(letters: string): number {
  if (!/^[A-Za-z]{1,3}$/.test(letters)) return -1
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  const col = n - 1
  return col > MAX_A1_COLUMN ? -1 : col
}

export function toA1(row: number, col: number): string {
  return `${columnToLetters(col)}${row + 1}`
}

const CELL_RE = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/

export function parseA1(ref: string): CellAddress | null {
  const m = CELL_RE.exec(ref.trim())
  if (!m) return null
  const col = lettersToColumn(m[1])
  const row = Number(m[2]) - 1
  if (col < 0 || row < 0 || row > MAX_A1_ROW) return null
  return { row, col }
}

export function normalizeRange(r: CellRange): CellRange {
  return {
    r1: Math.min(r.r1, r.r2),
    c1: Math.min(r.c1, r.c2),
    r2: Math.max(r.r1, r.r2),
    c2: Math.max(r.c1, r.c2),
  }
}

/** Parses "A1:C10" or a single cell "B2" into a normalized range. */
export function parseRange(input: string): CellRange | null {
  const parts = input.trim().split(':')
  if (parts.length === 1) {
    const a = parseA1(parts[0])
    return a ? { r1: a.row, c1: a.col, r2: a.row, c2: a.col } : null
  }
  if (parts.length !== 2) return null
  const a = parseA1(parts[0])
  const b = parseA1(parts[1])
  if (!a || !b) return null
  return normalizeRange({ r1: a.row, c1: a.col, r2: b.row, c2: b.col })
}

export function rangeToA1(r: CellRange): string {
  const n = normalizeRange(r)
  const start = toA1(n.r1, n.c1)
  return n.r1 === n.r2 && n.c1 === n.c2 ? start : `${start}:${toA1(n.r2, n.c2)}`
}

export function rangeCellCount(r: CellRange): number {
  const n = normalizeRange(r)
  return (n.r2 - n.r1 + 1) * (n.c2 - n.c1 + 1)
}
