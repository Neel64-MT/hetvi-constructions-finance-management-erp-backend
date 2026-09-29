/**
 * Merged ranges, dropdown (list validation) rules and filters: geometry helpers, structural
 * shifting and value checks shared by the API and the editor.
 * Keep in sync with frontend/src/lib/spreadsheet/sheetRules.ts.
 */

import type { CellRange } from './address.js'
import type { StructuralChange } from './formula/refShift.js'

export interface DropdownOption {
  value: string
  /** Chip background (#rrggbb). */
  color?: string
}

export interface DropdownRule {
  id: string
  range: CellRange
  type: 'list'
  options: DropdownOption[]
  /** Reject values that are not in the list (otherwise they are only flagged). */
  strict: boolean
}

export const SHEET_RULE_LIMITS = {
  MAX_MERGES: 1_000,
  MAX_MERGE_CELLS: 100_000,
  MAX_RULES: 200,
  MAX_OPTIONS: 500,
  MAX_OPTION_LENGTH: 255,
} as const

/** Subset of a stored cell value that dropdown checks care about. */
export type RuleValue =
  | { type: 'text'; v: string }
  | { type: 'number'; v: number }
  | { type: 'boolean'; v: boolean }
  | { type: 'date'; v: string }
  | { type: 'formula'; v: string }

export const rangeArea = (r: CellRange) => (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1)

export const rangesOverlap = (a: CellRange, b: CellRange) =>
  a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2

export const rangeHas = (r: CellRange, row: number, col: number) =>
  row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2

export const sameRange = (a: CellRange, b: CellRange) =>
  a.r1 === b.r1 && a.c1 === b.c1 && a.r2 === b.r2 && a.c2 === b.c2

/** First pair of overlapping ranges, or null. */
export function findOverlap(ranges: CellRange[]): [CellRange, CellRange] | null {
  const sorted = [...ranges].sort((a, b) => a.r1 - b.r1)
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j].r1 <= sorted[i].r2; j++) {
      if (rangesOverlap(sorted[i], sorted[j])) return [sorted[i], sorted[j]]
    }
  }
  return null
}

/** Parts of `a` not covered by `b` (up to four rectangles). */
export function subtractRange(a: CellRange, b: CellRange): CellRange[] {
  if (!rangesOverlap(a, b)) return [a]
  const out: CellRange[] = []
  if (a.r1 < b.r1) out.push({ r1: a.r1, c1: a.c1, r2: b.r1 - 1, c2: a.c2 })
  if (a.r2 > b.r2) out.push({ r1: b.r2 + 1, c1: a.c1, r2: a.r2, c2: a.c2 })
  const r1 = Math.max(a.r1, b.r1)
  const r2 = Math.min(a.r2, b.r2)
  if (a.c1 < b.c1) out.push({ r1, c1: a.c1, r2, c2: b.c1 - 1 })
  if (a.c2 > b.c2) out.push({ r1, c1: b.c2 + 1, r2, c2: a.c2 })
  return out
}

/** Maps [lo, hi] on one axis through an insert/delete; null when the band is fully deleted. */
function shiftBand(lo: number, hi: number, change: StructuralChange): [number, number] | null {
  const { kind, index, count } = change
  if (kind === 'insert') {
    if (index <= lo) return [lo + count, hi + count]
    if (index <= hi) return [lo, hi + count]
    return [lo, hi]
  }
  const deletedBefore = (x: number) => Math.min(count, Math.max(0, x - index))
  const nlo = lo - deletedBefore(lo)
  const nhi = hi + 1 - deletedBefore(hi + 1) - 1
  return nhi < nlo ? null : [nlo, nhi]
}

/** A range after rows/columns are inserted or deleted; null when it was deleted entirely. */
export function shiftRange(range: CellRange, change: StructuralChange): CellRange | null {
  if (change.axis === 'row') {
    const band = shiftBand(range.r1, range.r2, change)
    return band ? { ...range, r1: band[0], r2: band[1] } : null
  }
  const band = shiftBand(range.c1, range.c2, change)
  return band ? { ...range, c1: band[0], c2: band[1] } : null
}

export function shiftMerges(merges: CellRange[], change: StructuralChange): CellRange[] {
  return merges
    .map((m) => shiftRange(m, change))
    .filter((m): m is CellRange => m !== null && rangeArea(m) > 1)
}

export function shiftRules(rules: DropdownRule[], change: StructuralChange): DropdownRule[] {
  const out: DropdownRule[] = []
  for (const rule of rules) {
    const range = shiftRange(rule.range, change)
    if (range) out.push({ ...rule, range })
  }
  return out
}

/** Merge covering the cell, if any. */
export function mergeAt(merges: CellRange[], row: number, col: number): CellRange | undefined {
  return merges.find((m) => rangeHas(m, row, col))
}

export function ruleAt(rules: DropdownRule[], row: number, col: number): DropdownRule | undefined {
  return rules.find((r) => rangeHas(r.range, row, col))
}

/** Comparable text of a literal value; null for values the list check does not apply to. */
export function ruleText(value: RuleValue | null | undefined): string | null {
  if (!value) return null
  switch (value.type) {
    case 'text':
      return value.v
    case 'number':
      return String(value.v)
    case 'boolean':
      return value.v ? 'TRUE' : 'FALSE'
    case 'date':
      return value.v
    case 'formula':
      return null
  }
}

/** Option matching `text` exactly, else case-insensitively (after trimming). */
export function optionFor(rule: DropdownRule, text: string): DropdownOption | undefined {
  const exact = rule.options.find((o) => o.value === text)
  if (exact) return exact
  const t = text.trim().toLowerCase()
  return rule.options.find((o) => o.value.trim().toLowerCase() === t)
}

/** Whether a strict rule accepts the value (empty cells and formulas are always accepted). */
export function ruleAccepts(rule: DropdownRule, value: RuleValue | null | undefined): boolean {
  const text = ruleText(value)
  if (text === null || text === '') return true
  return rule.options.some((o) => o.value === text)
}

/** Reads a JSON column into merges, dropping anything malformed. */
export function readMerges(json: unknown): CellRange[] {
  if (!Array.isArray(json)) return []
  return json.filter(isRange)
}

export function readRules(json: unknown): DropdownRule[] {
  if (!Array.isArray(json)) return []
  const out: DropdownRule[] = []
  for (const r of json) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    if (typeof o.id !== 'string' || !isRange(o.range) || !Array.isArray(o.options)) continue
    const options = o.options
      .filter((x): x is DropdownOption => !!x && typeof (x as DropdownOption).value === 'string')
      .map((x) => (typeof x.color === 'string' ? { value: x.value, color: x.color } : { value: x.value }))
    out.push({ id: o.id, range: o.range, type: 'list', options, strict: o.strict === true })
  }
  return out
}

// ---- filters ------------------------------------------------------------------------------

export const FILTER_CONDITIONS = [
  'empty', 'notEmpty',
  'textContains', 'textNotContains', 'textStartsWith', 'textEndsWith', 'textIs',
  'gt', 'gte', 'lt', 'lte', 'eq', 'neq', 'between',
] as const
export type FilterConditionType = (typeof FILTER_CONDITIONS)[number]

/** Number of arguments each condition takes. */
export const CONDITION_ARGS: Record<FilterConditionType, 0 | 1 | 2> = {
  empty: 0, notEmpty: 0,
  textContains: 1, textNotContains: 1, textStartsWith: 1, textEndsWith: 1, textIs: 1,
  gt: 1, gte: 1, lt: 1, lte: 1, eq: 1, neq: 1, between: 2,
}

export interface FilterCondition {
  type: FilterConditionType
  a?: string
  b?: string
}

export interface FilterColumn {
  col: number
  /** Displayed values to hide; values not listed (including new ones) stay visible. */
  hidden?: string[]
  /** Displayed values to show; everything else is hidden (Excel's model, used for imports). */
  visible?: string[]
  condition?: FilterCondition
}

/** One filter per sheet: the first row of `range` is the header row with the filter buttons. */
export interface SheetFilter {
  range: CellRange
  columns: FilterColumn[]
}

export const FILTER_LIMITS = {
  /** Listed values per column. */
  MAX_VALUES: 2_000,
  /** Listed values across all columns. */
  MAX_TOTAL_VALUES: 5_000,
  MAX_VALUE_LENGTH: 255,
  MAX_ARG_LENGTH: 255,
} as const

/** Key a displayed value is compared by (long values are compared by their prefix). */
export const filterKey = (text: string) => text.slice(0, FILTER_LIMITS.MAX_VALUE_LENGTH)

function numberOf(s: string | undefined): number | null {
  if (s === undefined) return null
  let t = s.replace(/,/g, '').trim()
  let scale = 1
  if (t.endsWith('%')) {
    t = t.slice(0, -1).trim()
    scale = 0.01
  }
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n * scale : null
}

/** Whether a cell (its displayed text, and its number when numeric) meets a filter condition. */
export function conditionMatches(cond: FilterCondition, text: string, num: number | null): boolean {
  const t = text.trim().toLowerCase()
  const a = (cond.a ?? '').trim().toLowerCase()
  const na = numberOf(cond.a)
  switch (cond.type) {
    case 'empty':
      return t === ''
    case 'notEmpty':
      return t !== ''
    case 'textContains':
      return t.includes(a)
    case 'textNotContains':
      return !t.includes(a)
    case 'textStartsWith':
      return t.startsWith(a)
    case 'textEndsWith':
      return t.endsWith(a)
    case 'textIs':
      return t === a
    case 'eq':
      return num !== null && na !== null ? num === na : t === a
    case 'neq':
      return num !== null && na !== null ? num !== na : t !== a
    case 'gt':
      return num !== null && na !== null && num > na
    case 'gte':
      return num !== null && na !== null && num >= na
    case 'lt':
      return num !== null && na !== null && num < na
    case 'lte':
      return num !== null && na !== null && num <= na
    case 'between': {
      const nb = numberOf(cond.b)
      return num !== null && na !== null && nb !== null && num >= Math.min(na, nb) && num <= Math.max(na, nb)
    }
  }
}

/** Compiles a column's criteria into a predicate over (displayed text, numeric value). */
export function compileFilterColumn(column: FilterColumn): (text: string, num: number | null) => boolean {
  const hidden = column.hidden ? new Set(column.hidden) : null
  const visible = column.visible ? new Set(column.visible) : null
  const cond = column.condition
  return (text, num) => {
    const key = filterKey(text)
    if (hidden?.has(key)) return false
    if (visible && !visible.has(key)) return false
    return cond ? conditionMatches(cond, text, num) : true
  }
}

export const columnIsFiltered = (c: FilterColumn) => !!(c.hidden?.length || c.visible || c.condition)

/** The filter after rows/columns are inserted or deleted; null when its range was deleted. */
export function shiftFilter(filter: SheetFilter | null, change: StructuralChange): SheetFilter | null {
  if (!filter) return null
  const range = shiftRange(filter.range, change)
  if (!range) return null
  if (change.axis !== 'col') return { ...filter, range }
  const columns: FilterColumn[] = []
  for (const c of filter.columns) {
    const band = shiftBand(c.col, c.col, change)
    if (band) columns.push({ ...c, col: band[0] })
  }
  return { range, columns }
}

const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined

export function readFilter(json: unknown): SheetFilter | null {
  if (!json || typeof json !== 'object') return null
  const o = json as Record<string, unknown>
  if (!isRange(o.range)) return null
  const range = o.range
  const columns: FilterColumn[] = []
  for (const raw of Array.isArray(o.columns) ? o.columns : []) {
    if (!raw || typeof raw !== 'object') continue
    const c = raw as Record<string, unknown>
    if (!Number.isInteger(c.col) || (c.col as number) < range.c1 || (c.col as number) > range.c2) continue
    const column: FilterColumn = { col: c.col as number }
    const hidden = strings(c.hidden)
    const visible = strings(c.visible)
    if (hidden) column.hidden = hidden
    else if (visible) column.visible = visible
    const cond = c.condition as Record<string, unknown> | undefined
    if (cond && FILTER_CONDITIONS.includes(cond.type as FilterConditionType)) {
      column.condition = { type: cond.type as FilterConditionType }
      if (typeof cond.a === 'string') column.condition.a = cond.a
      if (typeof cond.b === 'string') column.condition.b = cond.b
    }
    columns.push(column)
  }
  return { range: { r1: range.r1, c1: range.c1, r2: range.r2, c2: range.c2 }, columns }
}

function isRange(v: unknown): v is CellRange {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  return (
    Number.isInteger(r.r1) && Number.isInteger(r.c1) && Number.isInteger(r.r2) && Number.isInteger(r.c2) &&
    (r.r1 as number) >= 0 && (r.c1 as number) >= 0 &&
    (r.r2 as number) >= (r.r1 as number) && (r.c2 as number) >= (r.c1 as number)
  )
}
