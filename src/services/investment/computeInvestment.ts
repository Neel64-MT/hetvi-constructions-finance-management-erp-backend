import { round2 } from '../../shared/finance/money.js'

export type InvestmentStatusValue = 'active' | 'completed' | 'profit_running'

export interface InvestmentMoneyState {
  investmentAmount: number
  givenAmount: number
  pendingAmount: number
  profitAmount: number
}

export interface PaymentResult extends InvestmentMoneyState {
  profitPercent: number
  deltaGiven: number
  deltaPending: number
  deltaProfit: number
}

export interface TxLike {
  id: string
  date: string | Date
  createdAt: string | Date
  amount: number
}

export interface FoldedTx {
  id: string
  runningGivenAmount: number
  runningPendingAmount: number
  runningProfitAmount: number
}

export interface FoldResult {
  givenAmount: number
  pendingAmount: number
  profitAmount: number
  profitPercent: number
  status: InvestmentStatusValue
  rows: FoldedTx[]
}

export function pendingAmountOf(investmentAmount: number, givenAmount: number): number {
  return Math.max(0, round2(investmentAmount - givenAmount))
}

export function profitPercentOf(profitAmount: number, investmentAmount: number): number {
  if (investmentAmount <= 0) return 0
  return round2((profitAmount / investmentAmount) * 100)
}

export function expectedReturnOf(investmentAmount: number, tentativeDealPercent: number): number {
  return round2((investmentAmount * tentativeDealPercent) / 100)
}

export function currentReturnOf(givenAmount: number, profitAmount: number): number {
  return round2(givenAmount + profitAmount)
}

export function investmentStatusFor(pending: number, profit: number): InvestmentStatusValue {
  if (pending < -0.0001) return 'active'
  if (pending <= 0.0001 && profit > 0.0001) return 'profit_running'
  if (pending <= 0.0001) return 'completed'
  return 'active'
}

/**
 * Apply a single payment against current given/pending/profit.
 * If payment <= pending → increases given, decreases pending.
 * If payment > pending → fills given, overflow becomes profit.
 */
export function applyPayment(state: InvestmentMoneyState, payment: number): PaymentResult {
  const amount = round2(payment)
  const investmentAmount = round2(state.investmentAmount)
  let given = round2(state.givenAmount)
  let pending = pendingAmountOf(investmentAmount, given)
  let profit = round2(state.profitAmount)

  const beforeGiven = given
  const beforePending = pending
  const beforeProfit = profit

  if (amount <= pending + 0.0001) {
    given = round2(given + amount)
    pending = pendingAmountOf(investmentAmount, given)
  } else if (investmentAmount <= 0.0001) {
    // Import UPAD with no capital: remaining may go negative. Manual Record Payment
    // on a normal (amount > 0) investment still treats overflow as profit below.
    given = round2(given + amount)
    pending = round2(investmentAmount - given)
  } else {
    const overflow = round2(amount - pending)
    given = investmentAmount
    pending = 0
    profit = round2(profit + overflow)
  }

  return {
    investmentAmount,
    givenAmount: given,
    pendingAmount: pending,
    profitAmount: profit,
    profitPercent: profitPercentOf(profit, investmentAmount),
    deltaGiven: round2(given - beforeGiven),
    deltaPending: round2(pending - beforePending),
    deltaProfit: round2(profit - beforeProfit),
  }
}

function toSortKey(value: string | Date): string {
  if (value instanceof Date) return value.toISOString()
  return String(value)
}

/** Chronological ascending: date then createdAt. */
export function sortTxsAscending<T extends { date: string | Date; createdAt: string | Date }>(
  txs: T[],
): T[] {
  return txs.slice().sort((a, b) => {
    const aDate = toSortKey(a.date).slice(0, 10)
    const bDate = toSortKey(b.date).slice(0, 10)
    if (aDate !== bDate) return aDate < bDate ? -1 : 1
    const aAt = toSortKey(a.createdAt)
    const bAt = toSortKey(b.createdAt)
    if (aAt !== bAt) return aAt < bAt ? -1 : 1
    return 0
  })
}

/** Rebuild summary + running totals from ledger (source of truth). */
export function foldTransactions(investmentAmount: number, txs: TxLike[]): FoldResult {
  const amount = round2(investmentAmount)
  let state: InvestmentMoneyState = {
    investmentAmount: amount,
    givenAmount: 0,
    pendingAmount: amount,
    profitAmount: 0,
  }
  const rows: FoldedTx[] = []

  for (const tx of sortTxsAscending(txs)) {
    const paymentAmount =
      typeof tx.amount === 'number' ? tx.amount : Number(tx.amount)
    state = applyPayment(state, paymentAmount)
    rows.push({
      id: tx.id,
      runningGivenAmount: state.givenAmount,
      runningPendingAmount: state.pendingAmount,
      runningProfitAmount: state.profitAmount,
    })
  }

  return {
    givenAmount: state.givenAmount,
    pendingAmount: state.pendingAmount,
    profitAmount: state.profitAmount,
    profitPercent: profitPercentOf(state.profitAmount, amount),
    status: investmentStatusFor(state.pendingAmount, state.profitAmount),
    rows,
  }
}
