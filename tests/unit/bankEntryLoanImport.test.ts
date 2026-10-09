import { describe, expect, it } from 'vitest'
import { resolveImportPartyKey } from '../../src/services/common/import/importEntityKey.js'
import {
  inferLoanType,
  isLoanRepaymentRow,
  matchActiveLoanForRepayment,
} from '../../src/services/bankEntryImport/loanImport.js'
import {
  BANK_IMPORT_TYPE_INVESTOR,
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
    sitesByName: new Map(),
    secondarySitesByName: new Map(),
    secondarySitesById: new Map(),
    activeLoans: [],
    investorsByName: new Map([['hiteshbhai', { id: 'inv-1', name: 'Hiteshbhai' }]]),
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

describe('resolveImportPartyKey', () => {
  it('prefers real Site Name over Contractor', () => {
    expect(
      resolveImportPartyKey({
        siteName: 'Hiteshbhai',
        contractor: 'Other',
        partyName: 'Party',
      }),
    ).toBe('Hiteshbhai')
  })

  it('falls back to Contractor when Site Name is a Type placeholder', () => {
    expect(
      resolveImportPartyKey({
        siteName: 'Loan',
        contractor: 'Pratik',
        partyName: 'AAA Party',
      }),
    ).toBe('Pratik')
  })

  it('falls back to Party Name when Site and Contractor empty', () => {
    expect(
      resolveImportPartyKey({
        siteName: 'Investment',
        contractor: '-',
        partyName: 'kanubhai pasethi avel',
      }),
    ).toBe('kanubhai pasethi avel')
  })
})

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

  it('matches active loan by party title for repayment direction', () => {
    const hit = matchActiveLoanForRepayment(
      [
        {
          id: 'loan-1',
          title: 'Acme Finance',
          loanType: 'taken',
          vendorId: null,
          agencyId: 'agy-1',
        },
      ],
      { partyName: 'Acme Finance', operation: 'expense', agencyId: 'agy-1' },
    )
    expect(hit?.id).toBe('loan-1')
  })

  it('does not match when direction is disbursement for that loan type', () => {
    const hit = matchActiveLoanForRepayment(
      [
        {
          id: 'loan-1',
          title: 'Acme Finance',
          loanType: 'taken',
          vendorId: null,
          agencyId: 'agy-1',
        },
      ],
      { partyName: 'Acme Finance', operation: 'income', agencyId: 'agy-1' },
    )
    expect(hit).toBeUndefined()
  })
})

describe('classifySheet1Row loan routing', () => {
  it('routes Type=Loan to loan kind with match key from Contractor when Site is placeholder', () => {
    const outcome = classifySheet1Row(
      raw(9, {
        ...baseCells,
        'Site Name': 'Loan',
        Contractor: 'Pratik',
      }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.kind).toBe('loan')
      if (outcome.value.kind === 'loan') {
        expect(outcome.value.operation).toBe('income')
        expect(outcome.value.amount).toBe(500000)
        expect(outcome.value.title).toBe('Pratik')
        expect(outcome.value.partyName).toBe('Acme Finance')
        expect(outcome.value.fundingMode).toBe('bank')
        expect(outcome.value.agencyId).toBe('agy-1')
        expect(outcome.value.vendorId).toBeUndefined()
        expect(BANK_IMPORT_TYPE_LOAN).toBe('loan')
      }
    }
  })

  it('prefers Agency over Vendor when both share the party name', () => {
    const outcome = classifySheet1Row(
      raw(9, {
        ...baseCells,
        'Party Name': 'Shared Co',
        'Site Name': 'Loan',
        Contractor: '-',
      }),
      masters({
        vendorMaps: {
          vendorsByName: new Map([['shared co', { id: 'ven-s', name: 'Shared Co' }]]),
          agenciesByName: new Map([['shared co', { id: 'agy-s', name: 'Shared Co' }]]),
          aliasToVendorId: {},
        },
      }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'loan') {
      expect(outcome.value.agencyId).toBe('agy-s')
      expect(outcome.value.vendorId).toBeUndefined()
    }
  })

  it('uses Vendor only when Agency is missing', () => {
    const outcome = classifySheet1Row(
      raw(9, {
        ...baseCells,
        'Party Name': 'Vendor Only Ltd',
        'Site Name': 'Loan',
        Contractor: '-',
      }),
      masters({
        vendorMaps: {
          vendorsByName: new Map([['vendor only ltd', { id: 'ven-only', name: 'Vendor Only Ltd' }]]),
          agenciesByName: new Map(),
          aliasToVendorId: {},
        },
      }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok' && outcome.value.kind === 'loan') {
      expect(outcome.value.vendorId).toBe('ven-only')
      expect(outcome.value.agencyId).toBeUndefined()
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

  it('treats Type = Second exactly like Secondary', () => {
    const outcome = classifySheet1Row(
      raw(9, { ...baseCells, Type: 'Second', Expense: '1000', Income: '' }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') expect(outcome.value.kind).toBe('secondary')
  })

  describe('Type = HTC', () => {
    it('becomes a normal bank row with the Site Name site, flagged isHtc', () => {
      const outcome = classifySheet1Row(
        raw(9, { ...baseCells, Type: 'HTC', Expense: '1000', Income: '', 'Site Name': 'Meerut' }),
        masters({ sitesByName: new Map([['meerut', { id: 'site-meerut', name: 'Meerut' }]]) }),
        new Set(),
      )
      expect(outcome.kind).toBe('ok')
      if (outcome.kind === 'ok') {
        expect(outcome.value.kind).toBe('bank')
        if (outcome.value.kind === 'bank') {
          expect(outcome.value.isHtc).toBe(true)
          expect(outcome.value.siteId).toBe('site-meerut')
          expect(outcome.value.operation).toBe('expense')
        }
      }
    })

    it('is not turned into a loan repayment even when the party has an active loan', () => {
      const outcome = classifySheet1Row(
        raw(9, { ...baseCells, Type: 'htc' }),
        masters({
          activeLoans: [{ id: 'loan-1', title: 'Acme Finance', loanType: 'given', vendorId: null, agencyId: 'agy-1' }],
        }),
        new Set(),
      )
      expect(outcome.kind).toBe('ok')
      if (outcome.kind === 'ok') {
        expect(outcome.value.kind).toBe('bank')
        if (outcome.value.kind === 'bank') expect(outcome.value.isHtc).toBe(true)
      }
    })

    it('leaves other Types unflagged', () => {
      const outcome = classifySheet1Row(
        raw(9, { ...baseCells, Type: 'Site', Expense: '1000', Income: '' }),
        masters(),
        new Set(),
      )
      if (outcome.kind === 'ok' && outcome.value.kind === 'bank') expect(outcome.value.isHtc).toBeUndefined()
    })
  })

  describe('Second/Secondary site mapping', () => {
    const siteMasters = () =>
      masters({
        sitesByName: new Map([['meerut', { id: 'site-meerut', name: 'Meerut' }]]),
        secondarySitesByName: new Map([
          ['camp a', { id: 'sec-camp-a', siteId: 'site-delhi', mainSiteName: 'Delhi' }],
        ]),
      })
    const secondaryRow = (siteName: string) =>
      raw(9, { ...baseCells, Type: 'Second', Expense: '1000', Income: '', 'Site Name': siteName })

    it('maps a Secondary Sites master name to that secondary site', () => {
      const unresolved = new Map()
      const outcome = classifySheet1Row(secondaryRow('Camp A'), siteMasters(), new Set(), new Map(), new Map(), unresolved)
      expect(outcome.kind).toBe('ok')
      if (outcome.kind === 'ok' && outcome.value.kind === 'secondary') {
        expect(outcome.value.secondarySiteId).toBe('sec-camp-a')
        expect(outcome.value.siteId).toBe('site-delhi')
        expect(outcome.value.mainSiteName).toBe('Delhi')
      }
      expect(unresolved.size).toBe(0)
    })

    it('falls back to the main Sites master instead of pausing', () => {
      const unresolved = new Map()
      const outcome = classifySheet1Row(secondaryRow('Meerut'), siteMasters(), new Set(), new Map(), new Map(), unresolved)
      expect(outcome.kind).toBe('ok')
      if (outcome.kind === 'ok' && outcome.value.kind === 'secondary') {
        expect(outcome.value.secondarySiteId).toBeUndefined()
        expect(outcome.value.siteId).toBe('site-meerut')
        expect(outcome.value.mainSiteName).toBe('Meerut')
      }
      expect(unresolved.size).toBe(0)
    })

    it('still asks for mapping when the name is in neither master', () => {
      const unresolved = new Map()
      const outcome = classifySheet1Row(secondaryRow('Unknown Camp'), siteMasters(), new Set(), new Map(), new Map(), unresolved)
      expect(outcome.kind).toBe('ok')
      expect(unresolved.size).toBe(1)
    })
  })

  it('auto-links Type=Site expense to loan when party matches active taken loan', () => {
    const outcome = classifySheet1Row(
      raw(10, {
        ...baseCells,
        Type: 'Site',
        Income: '',
        Expense: '25000',
      }),
      masters({
        activeLoans: [
          {
            id: 'loan-taken-1',
            title: 'Acme Finance',
            loanType: 'taken',
            vendorId: null,
            agencyId: 'agy-1',
          },
        ],
      }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.kind).toBe('loan')
      if (outcome.value.kind === 'loan') {
        expect(outcome.value.operation).toBe('expense')
        expect(outcome.value.amount).toBe(25000)
      }
    }
  })

  it('keeps Type=Site as bank when no matching active loan', () => {
    const outcome = classifySheet1Row(
      raw(10, {
        ...baseCells,
        Type: 'Site',
        Income: '',
        Expense: '25000',
      }),
      masters({ activeLoans: [] }),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') expect(outcome.value.kind).toBe('bank')
  })
})

describe('classifySheet1Row investor routing', () => {
  it('routes Type=Investor to investment kind using Site Name as investor key', () => {
    const outcome = classifySheet1Row(
      raw(1, {
        'Sr.No': '1',
        Date: '01-08-2026',
        'Party Name': 'Hetvi Construction Ltd (HO Branch)',
        Income: '',
        Expense: '95.873',
        Contractor: 'Hetvi',
        'Site Name': 'Hiteshbhai',
        Type: BANK_IMPORT_TYPE_INVESTOR,
        'Bank Type': 'HDFC-1',
      }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.kind).toBe('investment')
      if (outcome.value.kind === 'investment') {
        expect(outcome.value.partyAlias).toBe('Hiteshbhai')
        expect(outcome.value.investorId).toBe('inv-1')
        expect(outcome.value.fundingMode).toBe('bank')
        expect(outcome.value.bankId).toBe('bank-hdfc')
        expect(outcome.value.isUpad).toBe(false)
      }
    }
  })

  it('routes Type=Upad as investment payout', () => {
    const outcome = classifySheet1Row(
      raw(2, {
        'Sr.No': '2',
        Date: '01-08-2026',
        'Party Name': 'ZZZ Party',
        Income: '',
        Expense: '5',
        Contractor: 'Hiteshbhai',
        'Site Name': '-',
        Type: 'Upad',
        'Bank Type': 'HDFC-1',
      }),
      masters(),
      new Set(),
    )
    expect(outcome.kind).toBe('ok')
    if (outcome.kind === 'ok') {
      expect(outcome.value.kind).toBe('investment')
      if (outcome.value.kind === 'investment') {
        expect(outcome.value.isUpad).toBe(true)
        expect(outcome.value.operation).toBe('expense')
        expect(outcome.value.partyAlias).toBe('Hiteshbhai')
      }
    }
  })
})
