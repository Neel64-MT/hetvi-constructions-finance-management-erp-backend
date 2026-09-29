/**
 * Allow-listed spreadsheet functions and value coercion rules.
 * Only functions registered here can ever run; there is no dynamic dispatch to JS.
 * Keep in sync with frontend/src/lib/spreadsheet/formula/functions.ts.
 */

import type { ErrorCode } from './tokenizer.js'

export class FormulaError {
  constructor(public readonly code: ErrorCode) {}
  toString(): string {
    return this.code
  }
}

/** `null` is an empty cell. */
export type Scalar = number | string | boolean | null
export type Value = Scalar | FormulaError

export type Arg = { kind: 'value'; value: Value } | { kind: 'range'; values: Value[] }

export const isError = (v: unknown): v is FormulaError => v instanceof FormulaError

export function toNumber(v: Value): number | FormulaError {
  if (isError(v)) return v
  if (typeof v === 'number') return v
  if (typeof v === 'boolean') return v ? 1 : 0
  if (v === null) return 0
  const t = v.trim()
  if (t !== '' && Number.isFinite(Number(t))) return Number(t)
  return new FormulaError('#VALUE!')
}

export function formatNumberForText(n: number): string {
  if (Number.isInteger(n)) return String(n)
  return String(Number(n.toPrecision(15)))
}

export function toText(v: Value): string | FormulaError {
  if (isError(v)) return v
  if (v === null) return ''
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'number') return formatNumberForText(v)
  return v
}

export function toBool(v: Value): boolean | FormulaError {
  if (isError(v)) return v
  if (typeof v === 'boolean') return v
  if (typeof v === 'number') return v !== 0
  if (v === null) return false
  const u = v.trim().toUpperCase()
  if (u === 'TRUE') return true
  if (u === 'FALSE') return false
  return new FormulaError('#VALUE!')
}

/** Numbers for aggregate functions: ranges skip text/bool/empty; direct args are coerced. */
function collectNumbers(args: Arg[]): number[] | FormulaError {
  const out: number[] = []
  for (const a of args) {
    if (a.kind === 'range') {
      for (const v of a.values) {
        if (isError(v)) return v
        if (typeof v === 'number') out.push(v)
      }
    } else {
      if (a.value === null) continue
      const n = toNumber(a.value)
      if (isError(n)) return n
      out.push(n)
    }
  }
  return out
}

function flatten(args: Arg[]): Value[] {
  const out: Value[] = []
  for (const a of args) {
    if (a.kind === 'range') out.push(...a.values)
    else out.push(a.value)
  }
  return out
}

function scalarArg(args: Arg[], i: number): Value {
  const a = args[i]
  if (!a) return null
  if (a.kind === 'range') return a.values.length === 1 ? a.values[0] : new FormulaError('#VALUE!')
  return a.value
}

function arity(args: Arg[], min: number, max: number): FormulaError | null {
  return args.length < min || args.length > max ? new FormulaError('#VALUE!') : null
}

type FnImpl = (args: Arg[]) => Value

const FUNCTIONS: Record<string, FnImpl> = {
  SUM: (args) => {
    const nums = collectNumbers(args)
    return isError(nums) ? nums : nums.reduce((s, n) => s + n, 0)
  },
  PRODUCT: (args) => {
    const nums = collectNumbers(args)
    if (isError(nums)) return nums
    return nums.length === 0 ? 0 : nums.reduce((s, n) => s * n, 1)
  },
  AVERAGE: (args) => {
    const nums = collectNumbers(args)
    if (isError(nums)) return nums
    if (nums.length === 0) return new FormulaError('#DIV/0!')
    return nums.reduce((s, n) => s + n, 0) / nums.length
  },
  MIN: (args) => {
    const nums = collectNumbers(args)
    if (isError(nums)) return nums
    return nums.length === 0 ? 0 : nums.reduce((m, n) => (n < m ? n : m), Infinity)
  },
  MAX: (args) => {
    const nums = collectNumbers(args)
    if (isError(nums)) return nums
    return nums.length === 0 ? 0 : nums.reduce((m, n) => (n > m ? n : m), -Infinity)
  },
  COUNT: (args) => flatten(args).filter((v) => typeof v === 'number').length,
  COUNTA: (args) => flatten(args).filter((v) => v !== null && v !== '').length,
  AND: (args) => {
    let seen = false
    for (const v of flatten(args)) {
      if (isError(v)) return v
      if (v === null || typeof v === 'string') continue
      seen = true
      if (!toBool(v)) return false
    }
    return seen ? true : new FormulaError('#VALUE!')
  },
  OR: (args) => {
    let seen = false
    let result = false
    for (const v of flatten(args)) {
      if (isError(v)) return v
      if (v === null || typeof v === 'string') continue
      seen = true
      if (toBool(v) === true) result = true
    }
    return seen ? result : new FormulaError('#VALUE!')
  },
  NOT: (args) => {
    const bad = arity(args, 1, 1)
    if (bad) return bad
    const b = toBool(scalarArg(args, 0))
    return isError(b) ? b : !b
  },
  ROUND: (args) => {
    const bad = arity(args, 1, 2)
    if (bad) return bad
    const n = toNumber(scalarArg(args, 0))
    const d = toNumber(scalarArg(args, 1))
    if (isError(n)) return n
    if (isError(d)) return d
    const digits = Math.trunc(d)
    if (Math.abs(digits) > 15) return new FormulaError('#NUM!')
    const f = 10 ** digits
    // toPrecision(15) removes binary noise (2.345*100 = 234.49999999999997) before rounding half away from zero.
    return (Math.sign(n) * Math.round(Number((Math.abs(n) * f).toPrecision(15)))) / f
  },
  ABS: (args) => {
    const bad = arity(args, 1, 1)
    if (bad) return bad
    const n = toNumber(scalarArg(args, 0))
    return isError(n) ? n : Math.abs(n)
  },
  CONCAT: (args) => {
    let out = ''
    for (const v of flatten(args)) {
      const t = toText(v)
      if (isError(t)) return t
      out += t
    }
    return out
  },
  LEN: (args) => {
    const bad = arity(args, 1, 1)
    if (bad) return bad
    const t = toText(scalarArg(args, 0))
    return isError(t) ? t : t.length
  },
  UPPER: (args) => {
    const bad = arity(args, 1, 1)
    if (bad) return bad
    const t = toText(scalarArg(args, 0))
    return isError(t) ? t : t.toUpperCase()
  },
  LOWER: (args) => {
    const bad = arity(args, 1, 1)
    if (bad) return bad
    const t = toText(scalarArg(args, 0))
    return isError(t) ? t : t.toLowerCase()
  },
  TRIM: (args) => {
    const bad = arity(args, 1, 1)
    if (bad) return bad
    const t = toText(scalarArg(args, 0))
    return isError(t) ? t : t.trim().replace(/\s+/g, ' ')
  },
}
FUNCTIONS.CONCATENATE = FUNCTIONS.CONCAT

/** Functions with lazy argument evaluation, implemented directly in the evaluator. */
export const LAZY_FUNCTIONS = new Set(['IF', 'IFERROR'])

export const SUPPORTED_FUNCTIONS: readonly string[] = [...Object.keys(FUNCTIONS), ...LAZY_FUNCTIONS].sort()

export function isKnownFunction(name: string): boolean {
  const upper = name.toUpperCase()
  return LAZY_FUNCTIONS.has(upper) || Object.prototype.hasOwnProperty.call(FUNCTIONS, upper)
}

export function callFunction(name: string, args: Arg[]): Value {
  const upper = name.toUpperCase()
  if (!Object.prototype.hasOwnProperty.call(FUNCTIONS, upper)) return new FormulaError('#NAME?')
  return FUNCTIONS[upper](args)
}
