import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseA1 } from '../../src/shared/spreadsheet/address.js'
import {
  FormulaEvaluator,
  isError,
  isSafeFormula,
  shiftFormula,
  translateFormula,
  tokenize,
  FormulaSyntaxError,
  type RawCellInput,
  type StructuralChange,
} from '../../src/shared/spreadsheet/formula/index.js'

interface Cases {
  grid: Record<string, number | string | boolean>
  evaluate: { formula: string; expected: number | string | boolean }[]
  unsafe: string[]
  shift: { formula: string; change: StructuralChange; expected: string }[]
  translate: { formula: string; dRow: number; dCol: number; expected: string }[]
}

const cases = JSON.parse(
  readFileSync(fileURLToPath(new URL('../fixtures/spreadsheetFormulaCases.json', import.meta.url)), 'utf8'),
) as Cases

function buildLookup(extra: Record<string, RawCellInput> = {}) {
  const map = new Map<string, RawCellInput>()
  for (const [a1, value] of Object.entries(cases.grid)) {
    const addr = parseA1(a1)!
    map.set(`${addr.row}:${addr.col}`, { value })
  }
  for (const [a1, cell] of Object.entries(extra)) {
    const addr = parseA1(a1)!
    map.set(`${addr.row}:${addr.col}`, cell)
  }
  return (row: number, col: number) => map.get(`${row}:${col}`)
}

function display(v: unknown) {
  return isError(v) ? v.code : v
}

describe('formula evaluation (shared vectors)', () => {
  const evaluator = new FormulaEvaluator(buildLookup())
  for (const c of cases.evaluate) {
    it(`${c.formula} -> ${String(c.expected)}`, () => {
      const result = display(evaluator.evaluateFormula(c.formula))
      if (typeof c.expected === 'number') expect(result).toBeCloseTo(c.expected, 10)
      else expect(result).toBe(c.expected)
    })
  }
})

describe('formula dependencies', () => {
  it('evaluates chained formula cells', () => {
    const ev = new FormulaEvaluator(
      buildLookup({ E1: { value: null, formula: '=A1*2' }, E2: { value: null, formula: '=E1+1' } }),
    )
    expect(ev.getValue(1, 4)).toBe(3)
  })

  it('detects circular references', () => {
    const ev = new FormulaEvaluator(
      buildLookup({ E1: { value: null, formula: '=E2+1' }, E2: { value: null, formula: '=E1+1' } }),
    )
    expect(display(ev.getValue(0, 4))).toBe('#REF!')
  })

  it('rejects oversized ranges', () => {
    const ev = new FormulaEvaluator(buildLookup(), { maxRangeCells: 10 })
    expect(display(ev.evaluateFormula('=SUM(A1:A100)'))).toBe('#VALUE!')
  })

  it('handles deep dependency chains without crashing', () => {
    const cells: Record<string, RawCellInput> = { A1: { value: 1 } }
    for (let r = 2; r <= 3000; r++) cells[`F${r}`] = { value: null, formula: `=F${r - 1}+1` }
    cells.F1 = { value: 0 }
    const ev = new FormulaEvaluator(buildLookup(cells))
    const v = ev.getValue(2999, 5)
    expect(typeof v === 'number' || isError(v)).toBe(true)
  })
})

describe('formula safety', () => {
  for (const f of cases.unsafe) {
    it(`treats ${f} as unsafe`, () => {
      expect(isSafeFormula(f)).toBe(false)
    })
  }

  it('accepts allow-listed formulas', () => {
    expect(isSafeFormula('=SUM(A1:A10)')).toBe(true)
    expect(isSafeFormula('=IF(A1>0,A1*B1,0)')).toBe(true)
  })

  it('rejects formulas longer than the limit', () => {
    expect(() => tokenize('1+'.repeat(3000) + '1')).toThrow(FormulaSyntaxError)
  })

  it('never executes JavaScript', () => {
    const ev = new FormulaEvaluator(() => undefined)
    expect(display(ev.evaluateFormula('=constructor("return process")()'))).toBe('#ERROR!')
    expect(display(ev.evaluateFormula('=__proto__(1)'))).toBe('#NAME?')
  })
})

describe('reference shifting', () => {
  for (const c of cases.shift) {
    it(`${c.formula} ${c.change.kind} ${c.change.axis} -> ${c.expected}`, () => {
      expect(shiftFormula(c.formula, c.change)).toBe(c.expected)
    })
  }
  for (const c of cases.translate) {
    it(`${c.formula} moved (${c.dRow},${c.dCol}) -> ${c.expected}`, () => {
      expect(translateFormula(c.formula, c.dRow, c.dCol)).toBe(c.expected)
    })
  }
})
