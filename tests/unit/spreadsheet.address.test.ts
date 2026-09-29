import { describe, expect, it } from 'vitest'
import {
  columnToLetters,
  lettersToColumn,
  parseA1,
  parseRange,
  rangeCellCount,
  rangeToA1,
  toA1,
} from '../../src/shared/spreadsheet/address.js'

describe('spreadsheet A1 addressing', () => {
  it('converts columns to letters and back', () => {
    for (const [col, letters] of [
      [0, 'A'],
      [25, 'Z'],
      [26, 'AA'],
      [51, 'AZ'],
      [701, 'ZZ'],
      [702, 'AAA'],
    ] as const) {
      expect(columnToLetters(col)).toBe(letters)
      expect(lettersToColumn(letters)).toBe(col)
    }
  })

  it('rejects invalid column labels', () => {
    expect(lettersToColumn('')).toBe(-1)
    expect(lettersToColumn('A1')).toBe(-1)
    expect(lettersToColumn('ZZZZ')).toBe(-1)
    expect(() => columnToLetters(-1)).toThrow()
  })

  it('parses and formats cells', () => {
    expect(parseA1('B3')).toEqual({ row: 2, col: 1 })
    expect(parseA1('$c$10')).toEqual({ row: 9, col: 2 })
    expect(parseA1('A0')).toBeNull()
    expect(parseA1('1A')).toBeNull()
    expect(toA1(0, 0)).toBe('A1')
  })

  it('parses and normalizes ranges', () => {
    expect(parseRange('C3:A1')).toEqual({ r1: 0, c1: 0, r2: 2, c2: 2 })
    expect(parseRange('B2')).toEqual({ r1: 1, c1: 1, r2: 1, c2: 1 })
    expect(parseRange('A1:B2:C3')).toBeNull()
    expect(parseRange('A1:')).toBeNull()
    expect(rangeToA1({ r1: 0, c1: 0, r2: 9, c2: 1 })).toBe('A1:B10')
    expect(rangeCellCount({ r1: 0, c1: 0, r2: 9, c2: 1 })).toBe(20)
  })
})
