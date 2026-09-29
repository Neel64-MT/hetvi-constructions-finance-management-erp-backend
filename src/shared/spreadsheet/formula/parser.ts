/**
 * Recursive-descent formula parser producing a small AST.
 * Keep in sync with frontend/src/lib/spreadsheet/formula/parser.ts.
 */

import { FormulaSyntaxError, tokenize, type ErrorCode, type Token } from './tokenizer.js'
import { isKnownFunction } from './functions.js'

export interface RefNode {
  type: 'ref'
  row: number
  col: number
  rowAbs: boolean
  colAbs: boolean
}

export type AstNode =
  | { type: 'num'; value: number }
  | { type: 'str'; value: string }
  | { type: 'bool'; value: boolean }
  | { type: 'err'; code: ErrorCode }
  | RefNode
  | { type: 'range'; start: RefNode; end: RefNode }
  | { type: 'func'; name: string; args: AstNode[] }
  | { type: 'unary'; op: '-' | '+'; arg: AstNode }
  | { type: 'bin'; op: string; left: AstNode; right: AstNode }

const MAX_DEPTH = 64
const MAX_ARGS = 255

const COMPARISON = new Set(['=', '<>', '<', '>', '<=', '>='])

class Parser {
  private pos = 0
  private depth = 0

  constructor(private readonly tokens: Token[]) {}

  parse(): AstNode {
    if (this.tokens.length === 0) throw new FormulaSyntaxError('Empty formula')
    const node = this.comparison()
    if (this.pos < this.tokens.length) {
      throw new FormulaSyntaxError(`Unexpected "${this.tokens[this.pos].text}"`)
    }
    return node
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos]
  }

  private isOp(ops: Set<string> | string[]): string | null {
    const t = this.peek()
    if (t?.type !== 'op') return null
    const has = Array.isArray(ops) ? ops.includes(t.text) : ops.has(t.text)
    return has ? t.text : null
  }

  private enter() {
    this.depth++
    if (this.depth > MAX_DEPTH) throw new FormulaSyntaxError('Formula is nested too deeply')
  }

  private leave() {
    this.depth--
  }

  private comparison(): AstNode {
    let left = this.concat()
    for (let op = this.isOp(COMPARISON); op; op = this.isOp(COMPARISON)) {
      this.pos++
      left = { type: 'bin', op, left, right: this.concat() }
    }
    return left
  }

  private concat(): AstNode {
    let left = this.additive()
    for (let op = this.isOp(['&']); op; op = this.isOp(['&'])) {
      this.pos++
      left = { type: 'bin', op, left, right: this.additive() }
    }
    return left
  }

  private additive(): AstNode {
    let left = this.multiplicative()
    for (let op = this.isOp(['+', '-']); op; op = this.isOp(['+', '-'])) {
      this.pos++
      left = { type: 'bin', op, left, right: this.multiplicative() }
    }
    return left
  }

  private multiplicative(): AstNode {
    let left = this.power()
    for (let op = this.isOp(['*', '/']); op; op = this.isOp(['*', '/'])) {
      this.pos++
      left = { type: 'bin', op, left, right: this.power() }
    }
    return left
  }

  private power(): AstNode {
    let left = this.unary()
    for (let op = this.isOp(['^']); op; op = this.isOp(['^'])) {
      this.pos++
      left = { type: 'bin', op, left, right: this.unary() }
    }
    return left
  }

  private unary(): AstNode {
    const op = this.isOp(['-', '+'])
    if (op) {
      this.pos++
      this.enter()
      const arg = this.unary()
      this.leave()
      return { type: 'unary', op: op as '-' | '+', arg }
    }
    return this.primary()
  }

  private primary(): AstNode {
    const t = this.peek()
    if (!t) throw new FormulaSyntaxError('Unexpected end of formula')
    this.pos++
    switch (t.type) {
      case 'number':
        return { type: 'num', value: t.num as number }
      case 'string':
        return { type: 'str', value: t.str as string }
      case 'bool':
        return { type: 'bool', value: t.bool as boolean }
      case 'error':
        return { type: 'err', code: t.str as ErrorCode }
      case 'ref': {
        const start: RefNode = { type: 'ref', ...t.ref! }
        if (this.peek()?.type === 'colon') {
          this.pos++
          const endTok = this.peek()
          if (endTok?.type !== 'ref') throw new FormulaSyntaxError('Invalid range')
          this.pos++
          return { type: 'range', start, end: { type: 'ref', ...endTok.ref! } }
        }
        return start
      }
      case 'ident':
        return this.call(t)
      case 'lparen': {
        this.enter()
        const inner = this.comparison()
        this.leave()
        if (this.peek()?.type !== 'rparen') throw new FormulaSyntaxError('Missing ")"')
        this.pos++
        return inner
      }
      default:
        throw new FormulaSyntaxError(`Unexpected "${t.text}"`)
    }
  }

  private call(nameTok: Token): AstNode {
    if (this.peek()?.type !== 'lparen') throw new FormulaSyntaxError(`Unknown name "${nameTok.text}"`)
    this.pos++
    this.enter()
    const args: AstNode[] = []
    if (this.peek()?.type !== 'rparen') {
      for (;;) {
        args.push(this.comparison())
        if (args.length > MAX_ARGS) throw new FormulaSyntaxError('Too many arguments')
        if (this.peek()?.type === 'comma') {
          this.pos++
          continue
        }
        break
      }
    }
    if (this.peek()?.type !== 'rparen') throw new FormulaSyntaxError('Missing ")"')
    this.pos++
    this.leave()
    return { type: 'func', name: nameTok.str as string, args }
  }
}

/** Parses an expression without the leading "=". Throws FormulaSyntaxError. */
export function parseExpression(expr: string): AstNode {
  return new Parser(tokenize(expr)).parse()
}

/** Parses a full formula string (must start with "="). */
export function parseFormula(formula: string): AstNode {
  if (!formula.startsWith('=')) throw new FormulaSyntaxError('Formula must start with "="')
  return parseExpression(formula.slice(1))
}

/** Collects every function name used in the AST. */
export function collectFunctions(node: AstNode, out = new Set<string>()): Set<string> {
  switch (node.type) {
    case 'func':
      out.add(node.name)
      node.args.forEach((a) => collectFunctions(a, out))
      break
    case 'unary':
      collectFunctions(node.arg, out)
      break
    case 'bin':
      collectFunctions(node.left, out)
      collectFunctions(node.right, out)
      break
    default:
      break
  }
  return out
}

/**
 * True when the formula parses with our grammar and only uses allow-listed functions.
 * Used to decide whether a formula may be exported/imported as a live formula
 * (anything else is treated as plain text to prevent formula injection).
 */
export function isSafeFormula(formula: string): boolean {
  try {
    const ast = parseFormula(formula)
    for (const name of collectFunctions(ast)) if (!isKnownFunction(name)) return false
    return true
  } catch {
    return false
  }
}
