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
  accruedInterest: number
  suggestedInterestDue: number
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
 * Accrue simple interest on a principal for a calendar period (bank reducing-balance).
 * `fromDate` → `toDate` via Actual/365; same-day periods are 0.
 */
function accruePeriod(params: {
  interestType: InterestTypeValue
  interestRate: number
  outstandingPrincipal: number
  fromDate: string | Date
  toDate: string | Date
}): number {
  return accrueInterest({
    interestType: params.interestType,
    interestRate: params.interestRate,
    outstandingPrincipal: params.outstandingPrincipal,
    loanDate: params.fromDate,
    asOfDate: params.toDate,
  })
}

/**
 * Rebuild outstanding balances like a bank loan ledger:
 * 1. Accrue interest on current principal from last event → this payment date
 * 2. Apply payment (interest already allocated by caller; fold only totals)
 * 3. Reduce principal
 * 4. After last payment, accrue unpaid interest to asOfDate on remaining principal
 *
 * This keeps lifetime accrued interest intact after principal pay-down (unlike
 * recalculating P×R×T from loan start on the reduced principal).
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
  let accruedInterest = 0
  let outstandingPrincipal = principal
  let lastAccrualDate: string | Date = params.loanDate
  const rows: FoldedRepayment[] = []

  for (const row of sortRepaymentsAscending(params.repayments)) {
    const periodInterest = accruePeriod({
      interestType: params.interestType,
      interestRate: params.interestRate,
      outstandingPrincipal,
      fromDate: lastAccrualDate,
      toDate: row.date,
    })
    accruedInterest = round2(accruedInterest + periodInterest)
    lastAccrualDate = row.date

    totalPrincipalPaid = round2(totalPrincipalPaid + round2(row.principalPaid))
    totalInterestPaid = round2(totalInterestPaid + round2(row.interestPaid))
    outstandingPrincipal = outstandingPrincipalOf(principal, totalPrincipalPaid)

    const outstandingInterest = Math.max(0, round2(accruedInterest - totalInterestPaid))
    const totalOutstanding = round2(outstandingPrincipal + outstandingInterest)

    rows.push({
      id: row.id,
      runningOutstandingPrincipal: outstandingPrincipal,
      runningOutstandingInterest: outstandingInterest,
      runningTotalOutstanding: totalOutstanding,
    })
  }

  const asOf = params.asOfDate ?? new Date()
  const tailInterest = accruePeriod({
    interestType: params.interestType,
    interestRate: params.interestRate,
    outstandingPrincipal,
    fromDate: lastAccrualDate,
    toDate: asOf,
  })
  accruedInterest = round2(accruedInterest + tailInterest)

  const outstandingInterest = Math.max(0, round2(accruedInterest - totalInterestPaid))
  const totalOutstanding = round2(outstandingPrincipal + outstandingInterest)
  const due = suggestedInterestDue(accruedInterest, totalInterestPaid)

  return {
    totalPrincipalPaid,
    totalInterestPaid,
    outstandingPrincipal,
    outstandingInterest,
    totalOutstanding,
    accruedInterest,
    suggestedInterestDue: due,
    status: loanStatusFor(outstandingPrincipal, outstandingInterest, params.currentStatus),
    rows,
  }
}

/**
 * Outstanding / accrued summary. Pass `repayments` for bank-style reducing balance;
 * without them, accrues on full remaining principal from loan date → asOf (no history).
 */
export function summarizeOutstanding(params: {
  principalAmount: number
  interestType: InterestTypeValue
  interestRate: number
  loanDate: string | Date
  totalPrincipalPaid?: number
  totalInterestPaid?: number
  repayments?: LoanRepaymentLike[]
  asOfDate?: string | Date
}): LoanOutstandingSummary {
  const originalPrincipal = round2(params.principalAmount)

  if (params.repayments && params.repayments.length > 0) {
    const folded = foldRepayments({
      principalAmount: originalPrincipal,
      interestType: params.interestType,
      interestRate: params.interestRate,
      loanDate: params.loanDate,
      repayments: params.repayments,
      asOfDate: params.asOfDate,
    })
    return {
      originalPrincipal,
      totalPrincipalPaid: folded.totalPrincipalPaid,
      totalInterestPaid: folded.totalInterestPaid,
      outstandingPrincipal: folded.outstandingPrincipal,
      outstandingInterest: folded.outstandingInterest,
      totalOutstanding: folded.totalOutstanding,
      accruedInterest: folded.accruedInterest,
      suggestedInterestDue: folded.suggestedInterestDue,
    }
  }

  const totalPrincipalPaid = round2(params.totalPrincipalPaid ?? 0)
  const totalInterestPaid = round2(params.totalInterestPaid ?? 0)
  const outstandingPrincipal = outstandingPrincipalOf(originalPrincipal, totalPrincipalPaid)
  // No repayment history: accrue on current outstanding from loan start (disbursement only).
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

/**
 * Apply a payment interest-first, then principal.
 * Caps at remaining interest + principal so a final settlement can reach exactly zero.
 */
export function allocateRepaymentInterestFirst(params: {
  paidAmount: number
  outstandingPrincipal: number
  outstandingInterest: number
}): { paidAmount: number; principalPaid: number; interestPaid: number } {
  const interestCap = round2(Math.max(0, params.outstandingInterest))
  const principalCap = round2(Math.max(0, params.outstandingPrincipal))
  const maxPayable = round2(interestCap + principalCap)
  let paid = round2(Math.max(0, params.paidAmount))
  if (paid > maxPayable) paid = maxPayable

  // Final settlement: clear both buckets exactly (avoid leaving ₹0.01 residue).
  if (maxPayable > 0 && paid + EPS >= maxPayable) {
    return {
      paidAmount: maxPayable,
      principalPaid: principalCap,
      interestPaid: interestCap,
    }
  }

  const interestPaid = round2(Math.min(paid, interestCap))
  const principalPaid = round2(Math.min(paid - interestPaid, principalCap))
  return {
    paidAmount: round2(principalPaid + interestPaid),
    principalPaid,
    interestPaid,
  }
}
