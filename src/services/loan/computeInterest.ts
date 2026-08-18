import { round2 } from '../../shared/finance/money.js'
import { ValidationAppError } from '../../shared/exceptions/AppError.js'

export type InterestTypeValue = 'none' | 'simple' | 'compound'

export interface InterestAccrualInput {
  interestType: InterestTypeValue
  interestRate: number
  outstandingPrincipal: number
  loanDate: string | Date
  asOfDate: string | Date
}

export interface InterestStrategy {
  readonly type: InterestTypeValue
  accrue(input: InterestAccrualInput): number
}

function toUtcDate(value: string | Date): Date {
  if (value instanceof Date) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()))
  }
  const iso = String(value).slice(0, 10)
  return new Date(`${iso}T00:00:00.000Z`)
}

/** Actual/365 year fraction between two calendar dates (never negative). */
export function yearFractionActual365(from: string | Date, to: string | Date): number {
  const start = toUtcDate(from)
  const end = toUtcDate(to)
  const ms = end.getTime() - start.getTime()
  if (ms <= 0) return 0
  const days = Math.floor(ms / (24 * 60 * 60 * 1000))
  return days / 365
}

class NoneInterestStrategy implements InterestStrategy {
  readonly type = 'none' as const
  accrue(): number {
    return 0
  }
}

class SimpleInterestStrategy implements InterestStrategy {
  readonly type = 'simple' as const
  accrue(input: InterestAccrualInput): number {
    const principal = round2(Math.max(0, input.outstandingPrincipal))
    const rate = Math.max(0, input.interestRate)
    if (principal <= 0 || rate <= 0) return 0
    const fraction = yearFractionActual365(input.loanDate, input.asOfDate)
    return round2(principal * (rate / 100) * fraction)
  }
}

class CompoundInterestStrategy implements InterestStrategy {
  readonly type = 'compound' as const
  /** Future-ready: no accrual yet; principal fold still works. */
  accrue(): number {
    return 0
  }
}

const strategies: Record<InterestTypeValue, InterestStrategy> = {
  none: new NoneInterestStrategy(),
  simple: new SimpleInterestStrategy(),
  compound: new CompoundInterestStrategy(),
}

export function getInterestStrategy(type: InterestTypeValue): InterestStrategy {
  return strategies[type]
}

/** Accrue interest. Compound is storable but not calculated — returns 0 and callers may surface a warning. */
export function accrueInterest(input: InterestAccrualInput): number {
  if (input.interestType === 'compound') {
    return 0
  }
  return getInterestStrategy(input.interestType).accrue(input)
}

/** Throws when compound is requested for explicit interest calculation APIs. */
export function accrueInterestOrThrow(input: InterestAccrualInput): number {
  if (input.interestType === 'compound') {
    throw new ValidationAppError('Compound interest is not enabled yet', {
      interestType: 'Not implemented',
    })
  }
  return getInterestStrategy(input.interestType).accrue(input)
}

export function suggestedInterestDue(accruedInterest: number, totalInterestPaid: number): number {
  return Math.max(0, round2(accruedInterest - totalInterestPaid))
}
