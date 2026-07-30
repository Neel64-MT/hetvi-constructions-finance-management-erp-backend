export type BillRefundSettings = {
  refundApply: boolean
}

export type EntryRefundSettings = {
  refundApply: boolean
}

export type RefundableLeg = {
  entryType: string
  entryClass: string
  flowType: string | null
  source: string
  refundApply: boolean
  refundOfEntryId: string | null
}

/** Bill-linked entries use the bill setting; manual/import entries use their own setting. */
export function isRefundEligible(
  source: string,
  bill: BillRefundSettings | null,
  entry: EntryRefundSettings | null,
): boolean {
  if (source === 'refund') return false
  if (source === 'bill') return bill?.refundApply === true
  if (source === 'manual' || source === 'import') return entry?.refundApply === true
  return false
}

/**
 * A register row can be refunded when it is an original operating leg:
 *  - money paid out (expense debit) — refunded back in as income, or
 *  - money received against a bill (income credit) — refunded back out as expense.
 * Refund legs themselves are never refundable, so refunds cannot chain.
 */
export function isRefundableOriginal(row: RefundableLeg): boolean {
  if (row.entryClass !== 'operating' || row.refundOfEntryId != null) return false
  if (row.entryType === 'debit' && row.flowType === 'expense') return true
  if (row.entryType !== 'credit' || row.flowType !== 'income') return false
  if (row.source === 'bill') return true
  return (row.source === 'manual' || row.source === 'import') && row.refundApply
}

/** A refund reverses the original leg. */
export function refundLegFor(original: { entryType: string }): {
  entryType: 'credit' | 'debit'
  flowType: 'income' | 'expense'
} {
  return original.entryType === 'debit'
    ? { entryType: 'credit', flowType: 'income' }
    : { entryType: 'debit', flowType: 'expense' }
}
