/**
 * AST evaluator with memoization and cycle detection.
 * Never uses eval/Function: only arithmetic and allow-listed functions are executed.
 * Keep in sync with frontend/src/lib/spreadsheet/formula/evaluator.ts.
 */

import { parseFormula, type AstNode } from './parser.js'
import {
  callFunction,
  FormulaError,
  isError,
  toBool,
  toNumber,
  toText,
  type Arg,
  type Scalar,
  type Value,
} from './functions.js'
import { FormulaSyntaxError } from './tokenizer.js'

export interface RawCellInput {
  /** Literal value (dates should already be converted to serial numbers). */
  value: Scalar
  /** Formula text including the leading "=" when the cell is a formula. */
  formula?: string | null
}

export type CellLookup = (row: number, col: number) => RawCellInput | undefined

export interface EvaluatorOptions {
  /** Max cells a single range reference may expand to. */
  maxRangeCells?: number
  /** Max depth of nested formula-cell dependencies. */
  maxDepth?: number
}

const DEFAULTS: Required<EvaluatorOptions> = { maxRangeCells: 100_000, maxDepth: 1_500 }

const key = (row: number, col: number) => `${row}:${col}`

export class FormulaEvaluator {
  private readonly cache = new Map<string, Value>()
  private readonly visiting = new Set<string>()
  private readonly astCache = new Map<string, AstNode | FormulaError>()
  private readonly opts: Required<EvaluatorOptions>
  private depth = 0

  constructor(
    private readonly lookup: CellLookup,
    opts: EvaluatorOptions = {},
  ) {
    this.opts = { ...DEFAULTS, ...opts }
  }

  /** Drop cached results (call after any cell changes). */
  invalidate(): void {
    this.cache.clear()
  }

  /** Computed value of a cell (formula cells are evaluated). Empty cells are `null`. */
  getValue(row: number, col: number): Value {
    const raw = this.lookup(row, col)
    if (!raw) return null
    if (!raw.formula) return raw.value
    const k = key(row, col)
    const cached = this.cache.get(k)
    if (cached !== undefined) return cached
    if (this.visiting.has(k)) return new FormulaError('#REF!')
    if (this.depth >= this.opts.maxDepth) return new FormulaError('#ERROR!')
    this.visiting.add(k)
    this.depth++
    let result: Value
    try {
      result = this.evaluateFormula(raw.formula)
    } catch (err) {
      if (err instanceof RangeError) result = new FormulaError('#ERROR!')
      else throw err
    } finally {
      this.depth--
      this.visiting.delete(k)
    }
    this.cache.set(k, result)
    return result
  }

  /** Evaluates formula text (with leading "="). Returns a scalar or FormulaError. */
  evaluateFormula(formula: string): Value {
    const ast = this.getAst(formula)
    if (isError(ast)) return ast
    const v = this.evalScalar(ast)
    if (v === null) return 0
    if (typeof v === 'number' && !Number.isFinite(v)) return new FormulaError('#NUM!')
    return v
  }

  private getAst(formula: string): AstNode | FormulaError {
    let ast = this.astCache.get(formula)
    if (!ast) {
      try {
        ast = parseFormula(formula)
      } catch (err) {
        if (!(err instanceof FormulaSyntaxError)) throw err
        ast = new FormulaError('#ERROR!')
      }
      if (this.astCache.size > 5_000) this.astCache.clear()
      this.astCache.set(formula, ast)
    }
    return ast
  }

  private rangeValues(node: Extract<AstNode, { type: 'range' }>): Value[] | FormulaError {
    const r1 = Math.min(node.start.row, node.end.row)
    const r2 = Math.max(node.start.row, node.end.row)
    const c1 = Math.min(node.start.col, node.end.col)
    const c2 = Math.max(node.start.col, node.end.col)
    if ((r2 - r1 + 1) * (c2 - c1 + 1) > this.opts.maxRangeCells) return new FormulaError('#VALUE!')
    const out: Value[] = []
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) out.push(this.getValue(r, c))
    return out
  }

  private evalScalar(node: AstNode): Value {
    switch (node.type) {
      case 'num':
        return node.value
      case 'str':
        return node.value
      case 'bool':
        return node.value
      case 'err':
        return new FormulaError(node.code)
      case 'ref':
        return this.getValue(node.row, node.col)
      case 'range': {
        const vals = this.rangeValues(node)
        if (isError(vals)) return vals
        return vals.length === 1 ? vals[0] : new FormulaError('#VALUE!')
      }
      case 'unary': {
        const n = toNumber(this.evalScalar(node.arg))
        if (isError(n)) return n
        return node.op === '-' ? -n : n
      }
      case 'bin':
        return this.evalBinary(node.op, node.left, node.right)
      case 'func':
        return this.evalFunction(node.name, node.args)
      default:
        return new FormulaError('#ERROR!')
    }
  }

  private evalBinary(op: string, leftNode: AstNode, rightNode: AstNode): Value {
    const left = this.evalScalar(leftNode)
    if (isError(left)) return left
    const right = this.evalScalar(rightNode)
    if (isError(right)) return right

    if (op === '&') {
      const a = toText(left)
      const b = toText(right)
      if (isError(a)) return a
      if (isError(b)) return b
      return a + b
    }
    if (op === '=' || op === '<>' || op === '<' || op === '>' || op === '<=' || op === '>=') {
      const c = compareValues(left, right)
      switch (op) {
        case '=':
          return c === 0
        case '<>':
          return c !== 0
        case '<':
          return c < 0
        case '>':
          return c > 0
        case '<=':
          return c <= 0
        default:
          return c >= 0
      }
    }
    const a = toNumber(left)
    if (isError(a)) return a
    const b = toNumber(right)
    if (isError(b)) return b
    switch (op) {
      case '+':
        return a + b
      case '-':
        return a - b
      case '*':
        return a * b
      case '/':
        return b === 0 ? new FormulaError('#DIV/0!') : a / b
      case '^': {
        const r = a ** b
        return Number.isFinite(r) ? r : new FormulaError('#NUM!')
      }
      default:
        return new FormulaError('#ERROR!')
    }
  }

  private evalFunction(name: string, argNodes: AstNode[]): Value {
    if (name === 'IF') {
      if (argNodes.length < 2 || argNodes.length > 3) return new FormulaError('#VALUE!')
      const cond = toBool(this.evalScalar(argNodes[0]))
      if (isError(cond)) return cond
      if (cond) return this.evalScalar(argNodes[1])
      return argNodes[2] ? this.evalScalar(argNodes[2]) : false
    }
    if (name === 'IFERROR') {
      if (argNodes.length !== 2) return new FormulaError('#VALUE!')
      const v = this.evalScalar(argNodes[0])
      return isError(v) ? this.evalScalar(argNodes[1]) : v
    }
    const args: Arg[] = []
    for (const n of argNodes) {
      if (n.type === 'range') {
        const vals = this.rangeValues(n)
        if (isError(vals)) return vals
        args.push({ kind: 'range', values: vals })
      } else {
        args.push({ kind: 'value', value: this.evalScalar(n) })
      }
    }
    return callFunction(name, args)
  }
}

const TYPE_RANK = (v: Scalar): number => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)

/** Excel-like ordering: numbers < text < booleans; text is case-insensitive; empty adapts to the other side. */
export function compareValues(a: Scalar, b: Scalar): number {
  if (a === null && b === null) return 0
  if (a === null) a = typeof b === 'number' ? 0 : typeof b === 'string' ? '' : false
  if (b === null) b = typeof a === 'number' ? 0 : typeof a === 'string' ? '' : false
  const ra = TYPE_RANK(a)
  const rb = TYPE_RANK(b)
  if (ra !== rb) return ra - rb
  if (typeof a === 'string' && typeof b === 'string') {
    const x = a.toLowerCase()
    const y = b.toLowerCase()
    return x < y ? -1 : x > y ? 1 : 0
  }
  const x = Number(a)
  const y = Number(b)
  return x < y ? -1 : x > y ? 1 : 0
}

/** Serial day number used by spreadsheets for dates (1899-12-30 epoch, UTC). */
export function dateToSerial(d: Date): number {
  return d.getTime() / 86_400_000 + 25_569
}

export function serialToDate(serial: number): Date {
  return new Date(Math.round((serial - 25_569) * 86_400_000))
}
