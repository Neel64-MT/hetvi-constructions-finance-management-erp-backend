import { describe, expect, it } from 'vitest'
import { accrueInterest, yearFractionActual365 } from '../../src/services/loan/computeInterest.js'
import {
  allocateRepaymentInterestFirst,
  foldRepayments,
} from '../../src/services/loan/computeLoan.js'
import { round2 } from '../../src/shared/finance/money.js'

describe('foldRepayments bank-style reducing balance', () => {
  it('does not shrink accrued interest after principal is paid down', () => {
    const loanDate = '2025-08-20'
    const payDate = '2026-08-20'
    const principal = 250000
    const rate = 15

    const interestDueBefore = accrueInterest({
      interestType: 'simple',
      interestRate: rate,
      outstandingPrincipal: principal,
      loanDate,
      asOfDate: payDate,
    })
    expect(interestDueBefore).toBeGreaterThan(0)

    const split = allocateRepaymentInterestFirst({
      paidAmount: 51027,
      outstandingPrincipal: principal,
      outstandingInterest: interestDueBefore,
    })

    const folded = foldRepayments({
      principalAmount: principal,
      interestType: 'simple',
      interestRate: rate,
      loanDate,
      asOfDate: payDate,
      repayments: [
        {
          id: 'r1',
          date: payDate,
          createdAt: `${payDate}T10:00:00.000Z`,
          principalPaid: split.principalPaid,
          interestPaid: split.interestPaid,
        },
      ],
    })

    // Lifetime accrued stays at interest charged on full principal for the period
    expect(folded.accruedInterest).toBe(interestDueBefore)
    expect(folded.totalInterestPaid).toBe(split.interestPaid)
    expect(folded.outstandingInterest).toBe(0)
    expect(folded.suggestedInterestDue).toBe(0)
    expect(folded.outstandingPrincipal).toBe(round2(principal - split.principalPaid))

    // Old bug: recalculating P×R×T on reduced principal from loan start
    const wronglyRecalc = accrueInterest({
      interestType: 'simple',
      interestRate: rate,
      outstandingPrincipal: folded.outstandingPrincipal,
      loanDate,
      asOfDate: payDate,
    })
    expect(folded.accruedInterest).toBeGreaterThan(wronglyRecalc)
  })

  it('accrues further interest on remaining principal after a payment', () => {
    const loanDate = '2025-01-01'
    const payDate = '2025-07-01'
    const laterDate = '2026-01-01'
    const principal = 100000
    const rate = 12

    const dueAtPay = accrueInterest({
      interestType: 'simple',
      interestRate: rate,
      outstandingPrincipal: principal,
      loanDate,
      asOfDate: payDate,
    })

    const split = allocateRepaymentInterestFirst({
      paidAmount: dueAtPay + 20000,
      outstandingPrincipal: principal,
      outstandingInterest: dueAtPay,
    })

    const folded = foldRepayments({
      principalAmount: principal,
      interestType: 'simple',
      interestRate: rate,
      loanDate,
      asOfDate: laterDate,
      repayments: [
        {
          id: 'r1',
          date: payDate,
          createdAt: `${payDate}T10:00:00.000Z`,
          principalPaid: split.principalPaid,
          interestPaid: split.interestPaid,
        },
      ],
    })

    const afterPrincipal = round2(principal - split.principalPaid)
    const extra = accrueInterest({
      interestType: 'simple',
      interestRate: rate,
      outstandingPrincipal: afterPrincipal,
      loanDate: payDate,
      asOfDate: laterDate,
    })

    expect(folded.accruedInterest).toBe(round2(dueAtPay + extra))
    expect(folded.outstandingInterest).toBe(extra)
    expect(folded.suggestedInterestDue).toBe(extra)
    expect(yearFractionActual365(payDate, laterDate)).toBeGreaterThan(0)
  })
})
