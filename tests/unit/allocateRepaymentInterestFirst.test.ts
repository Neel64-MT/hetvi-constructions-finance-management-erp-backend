import { describe, expect, it } from 'vitest'
import { allocateRepaymentInterestFirst } from '../../src/services/loan/computeLoan.js'

describe('allocateRepaymentInterestFirst', () => {
  it('applies interest before principal', () => {
    const split = allocateRepaymentInterestFirst({
      paidAmount: 51027,
      outstandingPrincipal: 250000,
      outstandingInterest: 1027.4,
    })
    expect(split).toEqual({
      paidAmount: 51027,
      interestPaid: 1027.4,
      principalPaid: 49999.6,
    })
  })

  it('clears both buckets on final settlement', () => {
    const split = allocateRepaymentInterestFirst({
      paidAmount: 251027.4,
      outstandingPrincipal: 250000,
      outstandingInterest: 1027.4,
    })
    expect(split).toEqual({
      paidAmount: 251027.4,
      interestPaid: 1027.4,
      principalPaid: 250000,
    })
  })

  it('caps overpayment at total outstanding', () => {
    const split = allocateRepaymentInterestFirst({
      paidAmount: 999999,
      outstandingPrincipal: 1000,
      outstandingInterest: 50,
    })
    expect(split).toEqual({
      paidAmount: 1050,
      interestPaid: 50,
      principalPaid: 1000,
    })
  })

  it('can pay interest only when amount is within interest due', () => {
    const split = allocateRepaymentInterestFirst({
      paidAmount: 500,
      outstandingPrincipal: 250000,
      outstandingInterest: 1027.4,
    })
    expect(split).toEqual({
      paidAmount: 500,
      interestPaid: 500,
      principalPaid: 0,
    })
  })
})
