import { describe, expect, it } from 'vitest'
import {
  inferLoanType,
  isLoanRepaymentRow,
} from '../../src/services/bankEntryImport/loanImport.js'
import {
  BANK_IMPORT_TYPE_LOAN,
  BANK_IMPORT_TYPE_SECONDARY,
} from '../../src/services/bankEntryImport/types.js'
import { classifySheet1Row, type MasterLookupMaps } from '../../src/services/bankEntryImport/validate.js'
import type { ImportRawRow } from '../../src/services/bankEntryImport/types.js'

function raw(excelRow: number, cells: Record<string, string>): ImportRawRow {
  return { excelRow, cells }
}

function emptyVendorMaps() {
  return {
    vendorsByName: new Map<string, { id: string; name: string }>(),
    agenciesByName: new Map([['acme finance', { id: 'agy-1', name: 'Acme Finance' }]]),
    aliasToVendorId: {} as Record<string, string>,
  }
}

function masters(partial?: Partial<MasterLookupMaps>): MasterLookupMaps {
  return {
    categoriesByName: new Map(),
    subCategoriesByKey: new Map(),
    banksByName: new Map([['hdfc-1', { id: 'bank-hdfc', name: 'HDFC-1', status: 'active' }]]),
    aliasesByName: new Map(),
    vendorMaps: emptyVendorMaps(),
    secondarySitesByName: new Map(),
    secondarySitesById: new Map(),
    ...partial,
  }
}

const baseCells = {
  'Sr.No': '9',
  Date: '15-03-2026',
  'Party Name': 'Acme Finance',
  Expense: '',
  Income: '500000',
  Type: 'Loan',
  'Bank Type': 'HDFC-1',
}

describe('loan import helpers', () => {
  it('maps income to loan taken and expense to loan given', () => {
    expect(inferLoanType('income')).toBe('taken')
    expect(inferLoanType('expense')).toBe('given')
  })

  it('detects repayment direction', () => {
    expect(isLoanRepaymentRow('taken', 'expense')).toBe(true)
    expect(isLoanRepaymentRow('taken', 'income')).toBe(false)
    expect(isLoanRepaymentRow('given', 'income')).toBe(true)
    expect(isLoanRepaymentRow('given', 'expense')).toBe(false)
  })
})

describe('classifySheet1Row loan routing', () => {
  it('routes Type=Loan to loan kind', () => {
    const outcome = classifySheet1Row(raw(9, baseCells), masters(), new Set())
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.kind).toBe('loan')
      if (outcome.value.kind === 'loan') {
        expect(outcome.value.operation).toBe('income')
        expect(outcome.value.amount).toBe(500000)
        expect(outcome.value.agencyId).toBe('agy-1')
        expect(BANK_IMPORT_TYPE_LOAN).toBe('loan')
      }
    }
  })

  it('does not treat Loan as normal bank row', () => {
    const outcome = classifySheet1Row(
      raw(9, { ...baseCells, Type: BANK_IMPORT_TYPE_SECONDARY, Expense: '1000', Income: '' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') expect(outcome.value.kind).toBe('secondary')
  })
})
