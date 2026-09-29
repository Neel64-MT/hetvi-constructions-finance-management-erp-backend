/**
 * Formula tokenizer. Pure and dependency-free; never evaluates code.
 * Keep in sync with frontend/src/lib/spreadsheet/formula/tokenizer.ts.
 */

import { lettersToColumn, MAX_A1_ROW } from '../address.js'

export const MAX_FORMULA_LENGTH = 4_000

export const ERROR_LITERALS = ['#REF!', '#DIV/0!', '#VALUE!', '#NAME?', '#N/A', '#NUM!', '#ERROR!'] as const
export type ErrorCode = (typeof ERROR_LITERALS)[number]

export type TokenType =
  | 'number'
  | 'string'
  | 'bool'
  | 'ref'
  | 'ident'
  | 'error'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'colon'

export interface Token {
  type: TokenType
  /** Raw source text of the token. */
  text: string
  /** Start offset within the expression (after the leading "="). */
  start: number
  end: number
  /** Parsed payload for number/bool/string/ref tokens. */
  num?: number
  bool?: boolean
  str?: string
  ref?: { row: number; col: number; rowAbs: boolean; colAbs: boolean }
}

export class FormulaSyntaxError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FormulaSyntaxError'
  }
}

const OPERATORS = ['<>', '<=', '>=', '+', '-', '*', '/', '^', '&', '=', '<', '>']
const REF_RE = /^(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?![A-Za-z0-9_(])/
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_.]*/
const NUMBER_RE = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/

/** Tokenizes an expression (without the leading "="). */
export function tokenize(expr: string): Token[] {
  if (expr.length > MAX_FORMULA_LENGTH) throw new FormulaSyntaxError('Formula is too long')
  const tokens: Token[] = []
  let i = 0
  while (i < expr.length) {
    const ch = expr[i]
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++
      continue
    }
    const rest = expr.slice(i)

    if (ch === '"') {
      let j = i + 1
      let value = ''
      for (;;) {
        if (j >= expr.length) throw new FormulaSyntaxError('Unterminated string')
        if (expr[j] === '"') {
          if (expr[j + 1] === '"') {
            value += '"'
            j += 2
            continue
          }
          break
        }
        value += expr[j]
        j++
      }
      tokens.push({ type: 'string', text: expr.slice(i, j + 1), start: i, end: j + 1, str: value })
      i = j + 1
      continue
    }

    if (ch === '#') {
      const lit = ERROR_LITERALS.find((e) => rest.toUpperCase().startsWith(e))
      if (!lit) throw new FormulaSyntaxError('Unknown error literal')
      tokens.push({ type: 'error', text: lit, start: i, end: i + lit.length, str: lit })
      i += lit.length
      continue
    }

    const num = NUMBER_RE.exec(rest)
    if (num) {
      const text = num[0]
      tokens.push({ type: 'number', text, start: i, end: i + text.length, num: Number(text) })
      i += text.length
      continue
    }

    const ref = REF_RE.exec(rest)
    if (ref) {
      const col = lettersToColumn(ref[2])
      const row = Number(ref[4]) - 1
      if (col >= 0 && row >= 0 && row <= MAX_A1_ROW) {
        const text = ref[0]
        tokens.push({
          type: 'ref',
          text,
          start: i,
          end: i + text.length,
          ref: { row, col, colAbs: ref[1] === '$', rowAbs: ref[3] === '$' },
        })
        i += text.length
        continue
      }
    }

    const ident = IDENT_RE.exec(rest)
    if (ident) {
      const text = ident[0]
      const upper = text.toUpperCase()
      if (upper === 'TRUE' || upper === 'FALSE') {
        tokens.push({ type: 'bool', text, start: i, end: i + text.length, bool: upper === 'TRUE' })
      } else {
        tokens.push({ type: 'ident', text, start: i, end: i + text.length, str: upper })
      }
      i += text.length
      continue
    }

    const op = OPERATORS.find((o) => rest.startsWith(o))
    if (op) {
      tokens.push({ type: 'op', text: op, start: i, end: i + op.length })
      i += op.length
      continue
    }
    if (ch === '(' || ch === ')' || ch === ',' || ch === ':') {
      const type: TokenType = ch === '(' ? 'lparen' : ch === ')' ? 'rparen' : ch === ',' ? 'comma' : 'colon'
      tokens.push({ type, text: ch, start: i, end: i + 1 })
      i++
      continue
    }
    throw new FormulaSyntaxError(`Unexpected character "${ch}"`)
  }
  return tokens
}
