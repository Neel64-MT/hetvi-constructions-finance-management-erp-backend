/**
 * Reference rewriting for structural changes (insert/delete rows/columns) and
 * copy/paste translation of relative references. Operates on tokens so the rest
 * of the formula text is preserved verbatim.
 * Keep in sync with frontend/src/lib/spreadsheet/formula/refShift.ts.
 */

import { columnToLetters, MAX_A1_COLUMN, MAX_A1_ROW } from '../address.js'
import { tokenize, type Token } from './tokenizer.js'

export interface StructuralChange {
  axis: 'row' | 'col'
  kind: 'insert' | 'delete'
  index: number
  count: number
}

type RefParts = NonNullable<Token['ref']>

function refText(r: RefParts): string {
  return `${r.colAbs ? '$' : ''}${columnToLetters(r.col)}${r.rowAbs ? '$' : ''}${r.row + 1}`
}

const REF_ERROR = '#REF!'

function inBounds(r: RefParts): boolean {
  return r.row >= 0 && r.col >= 0 && r.row <= MAX_A1_ROW && r.col <= MAX_A1_COLUMN
}

/** Rewrites token spans. `rewrite` returns replacement text for [startIdx, endIdx] token span or null to keep. */
function rewriteTokens(
  formula: string,
  rewrite: (single: RefParts | null, range: [RefParts, RefParts] | null) => string | null,
): string {
  if (!formula.startsWith('=')) return formula
  const expr = formula.slice(1)
  let tokens: Token[]
  try {
    tokens = tokenize(expr)
  } catch {
    return formula
  }
  let out = ''
  let cursor = 0
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type !== 'ref') continue
    const colon = tokens[i + 1]
    const end = tokens[i + 2]
    let replacement: string | null
    let spanEnd: number
    if (colon?.type === 'colon' && end?.type === 'ref') {
      replacement = rewrite(null, [t.ref!, end.ref!])
      spanEnd = end.end
      i += 2
    } else {
      replacement = rewrite(t.ref!, null)
      spanEnd = t.end
    }
    if (replacement !== null) {
      out += expr.slice(cursor, t.start) + replacement
      cursor = spanEnd
    }
  }
  out += expr.slice(cursor)
  return `=${out}`
}

function shiftIndex(value: number, change: StructuralChange): number | null {
  const { kind, index, count } = change
  if (kind === 'insert') return value >= index ? value + count : value
  if (value >= index && value < index + count) return null
  return value >= index + count ? value - count : value
}

/** Adjusts references after rows/columns are inserted or deleted. Deleted refs become #REF!. */
export function shiftFormula(formula: string, change: StructuralChange): string {
  const field = change.axis === 'row' ? 'row' : 'col'
  return rewriteTokens(formula, (single, range) => {
    if (single) {
      const next = shiftIndex(single[field], change)
      if (next === null) return REF_ERROR
      if (next === single[field]) return null
      return refText({ ...single, [field]: next })
    }
    const [a, b] = range!
    const lo = Math.min(a[field], b[field])
    const hi = Math.max(a[field], b[field])
    let newLo: number
    let newHi: number
    if (change.kind === 'insert') {
      newLo = lo >= change.index ? lo + change.count : lo
      newHi = hi >= change.index ? hi + change.count : hi
    } else {
      const delEnd = change.index + change.count - 1
      if (lo >= change.index && hi <= delEnd) return REF_ERROR
      newLo = lo < change.index ? lo : lo > delEnd ? lo - change.count : change.index
      newHi = hi < change.index ? hi : hi > delEnd ? hi - change.count : change.index - 1
      if (newHi < newLo) return REF_ERROR
    }
    if (newLo === lo && newHi === hi) return null
    const aIsLo = a[field] <= b[field]
    const na = { ...a, [field]: aIsLo ? newLo : newHi }
    const nb = { ...b, [field]: aIsLo ? newHi : newLo }
    return `${refText(na)}:${refText(nb)}`
  })
}

/** Moves relative references by (dRow, dCol), as when copying a formula to another cell. */
export function translateFormula(formula: string, dRow: number, dCol: number): string {
  if (dRow === 0 && dCol === 0) return formula
  const move = (r: RefParts): RefParts => ({
    ...r,
    row: r.rowAbs ? r.row : r.row + dRow,
    col: r.colAbs ? r.col : r.col + dCol,
  })
  return rewriteTokens(formula, (single, range) => {
    if (single) {
      const m = move(single)
      return inBounds(m) ? refText(m) : REF_ERROR
    }
    const a = move(range![0])
    const b = move(range![1])
    return inBounds(a) && inBounds(b) ? `${refText(a)}:${refText(b)}` : REF_ERROR
  })
}
