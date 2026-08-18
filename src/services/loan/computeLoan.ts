import { round2 } from '../../shared/finance/money.js'
import {
  accrueInterest,
  type InterestTypeValue,
  suggestedInterestDue,
} from './computeInterest.js'

export type LoanStatusValue = 'active' | 'closed' | 'cancelled'

export interface LoanRepaymentLike {
  id: string
  date: string | Date
  createdAt: string | Date
  principalPaid: number
  interestPaid: number
}

export interface FoldedRepayment {
  id: string
  runningOutstandingPrincipal: number
  runningOutstandingInterest: number
  runningTotalOutstanding: number
}

export interface LoanFoldResult {
  totalPrincipalPaid: number
  totalInterestPaid: number
  outstandingPrincipal: number
  outstandingInterest: number
  totalOutstanding: number
  status: LoanStatusValue
  rows: FoldedRepayment[]
}

export interface LoanOutstandingSummary {
  originalPrincipal: number
  totalPrincipalPaid: number
  totalInterestPaid: number
  outstandingPrincipal: number
  outstandingInterest: number
  totalOutstanding: number
  accruedInterest: number
  suggestedInterestDue: number
}

const EPS = 0.0001

function toSortKey(value: string | Date): string {
  if (value instanceof Date) return value.toISOString()
  return String(value)
}

export function sortRepaymentsAscending<
  T extends { date: string | Date; createdAt: string | Date },
>(rows: T[]): T[] {
  return rows.slice().sort((a, b) => {
    const aDate = toSortKey(a.date).slice(0, 10)
    const bDate = toSortKey(b.date).slice(0, 10)
    if (aDate !== bDate) return aDate < bDate ? -1 : 1
    const aAt = toSortKey(a.createdAt)
    const bAt = toSortKey(b.createdAt)
    if (aAt !== bAt) return aAt < bAt ? -1 : 1
    return 0
  })
}

export function outstandingPrincipalOf(principal: number, totalPrincipalPaid: number): number {
  return Math.max(0, round2(principal - totalPrincipalPaid))
}

export function loanStatusFor(
  outstandingPrincipal: number,
  outstandingInterest: number,
  currentStatus?: LoanStatusValue,
): LoanStatusValue {
  if (currentStatus === 'cancelled') return 'cancelled'
  if (outstandingPrincipal <= EPS && outstandingInterest <= EPS) return 'closed'
  return 'active'
}

/**
 * Rebuild outstanding balances and running totals from repayment ledger.
 * Accrued interest at each step uses outstanding principal after that repayment.
 */
export function foldRepayments(params: {
  principalAmount: number
  interestType: InterestTypeValue
  interestRate: number
  loanDate: string | Date
  repayments: LoanRepaymentLike[]
  currentStatus?: LoanStatusValue
  asOfDate?: string | Date
}): LoanFoldResult {
  const principal = round2(params.principalAmount)
  let totalPrincipalPaid = 0
  let totalInterestPaid = 0
  const rows: FoldedRepayment[] = []

  for (const row of sortRepaymentsAscending(params.repayments)) {
    totalPrincipalPaid = round2(totalPrincipalPaid + round2(row.principalPaid))
    totalInterestPaid = round2(totalInterestPaid + round2(row.interestPaid))

    const outstandingPrincipal = outstandingPrincipalOf(principal, totalPrincipalPaid)
    const accrued = accrueInterest({
      interestType: params.interestType,
      interestRate: params.interestRate,
      outstandingPrincipal,
      loanDate: params.loanDate,
      asOfDate: row.date,
    })
    const outstandingInterest = Math.max(0, round2(accrued - totalInterestPaid))
    const totalOutstanding = round2(outstandingPrincipal + outstandingInterest)

    rows.push({
      id: row.id,
      runningOutstandingPrincipal: outstandingPrincipal,
      runningOutstandingInterest: outstandingInterest,
      runningTotalOutstanding: totalOutstanding,
    })
  }

  const asOf = params.asOfDate ?? new Date()
  const outstandingPrincipal = outstandingPrincipalOf(principal, totalPrincipalPaid)
  const accrued = accrueInterest({
    interestType: params.interestType,
    interestRate: params.interestRate,
    outstandingPrincipal,
    loanDate: params.loanDate,
    asOfDate: asOf,
  })
  const outstandingInterest = Math.max(0, round2(accrued - totalInterestPaid))
  const totalOutstanding = round2(outstandingPrincipal + outstandingInterest)

  return {
    totalPrincipalPaid,
    totalInterestPaid,
    outstandingPrincipal,
    outstandingInterest,
    totalOutstanding,
    status: loanStatusFor(outstandingPrincipal, outstandingInterest, params.currentStatus),
    rows,
  }
}

export function summarizeOutstanding(params: {
  principalAmount: number
  interestType: InterestTypeValue
  interestRate: number
  loanDate: string | Date
  totalPrincipalPaid: number
  totalInterestPaid: number
  asOfDate?: string | Date
}): LoanOutstandingSummary {
  const originalPrincipal = round2(params.principalAmount)
  const totalPrincipalPaid = round2(params.totalPrincipalPaid)
  const totalInterestPaid = round2(params.totalInterestPaid)
  const outstandingPrincipal = outstandingPrincipalOf(originalPrincipal, totalPrincipalPaid)
  const accruedInterest = accrueInterest({
    interestType: params.interestType,
    interestRate: params.interestRate,
    outstandingPrincipal,
    loanDate: params.loanDate,
    asOfDate: params.asOfDate ?? new Date(),
  })
  const outstandingInterest = Math.max(0, round2(accruedInterest - totalInterestPaid))

  return {
    originalPrincipal,
    totalPrincipalPaid,
    totalInterestPaid,
    outstandingPrincipal,
    outstandingInterest,
    totalOutstanding: round2(outstandingPrincipal + outstandingInterest),
    accruedInterest,
    suggestedInterestDue: suggestedInterestDue(accruedInterest, totalInterestPaid),
  }
}

export function amountsMatchPaid(
  paidAmount: number,
  principalPaid: number,
  interestPaid: number,
): boolean {
  return Math.abs(round2(principalPaid + interestPaid) - round2(paidAmount)) <= EPS
}
