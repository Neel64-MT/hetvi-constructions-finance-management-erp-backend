import { describe, expect, it } from 'vitest'
import {
  createBankToBankBodySchema,
  createPartnerToCashBodySchema,
  createTransferBodySchema,
  updateTransferBodySchema,
} from '../../src/validators/transfer.validator.js'
import { createRefundBodySchema } from '../../src/validators/refund.validator.js'
import { createBillBodySchema } from '../../src/validators/bill.validator.js'
import {
  isRefundEligible,
  isRefundableOriginal,
  refundLegFor,
} from '../../src/shared/finance/refundEligibility.js'

describe('transfer validators', () => {
  const base = {
    amount: 1000,
    date: '2026-07-29',
    title: 'Test',
    reference: 'REF-1',
    notes: 'note',
  }

  it('rejects bank-to-bank when source and destination are the same', () => {
    const id = '550e8400-e29b-41d4-a716-446655440000'
    const result = createBankToBankBodySchema.safeParse({
      ...base,
      fromBankId: id,
      toBankId: id,
    })
    expect(result.success).toBe(false)
  })

  it('accepts valid bank-to-bank body', () => {
    const result = createBankToBankBodySchema.safeParse({
      ...base,
      fromBankId: '550e8400-e29b-41d4-a716-446655440001',
      toBankId: '550e8400-e29b-41d4-a716-446655440002',
    })
    expect(result.success).toBe(true)
  })

  it('accepts an optional vendor party for bank and cash transfers', () => {
    const result = createTransferBodySchema.safeParse({
      ...base,
      bankId: '550e8400-e29b-41d4-a716-446655440001',
      vendorId: '550e8400-e29b-41d4-a716-446655440004',
    })
    expect(result.success).toBe(true)
  })

  it('requires parentTransferId for partner-to-cash', () => {
    const result = createPartnerToCashBodySchema.safeParse({
      ...base,
      partnerId: '550e8400-e29b-41d4-a716-446655440003',
    })
    expect(result.success).toBe(false)
  })

  it('accepts an amount and details update without changing transfer endpoints', () => {
    const result = updateTransferBodySchema.safeParse(base)
    expect(result.success).toBe(true)
    expect(result.success && 'bankId' in result.data).toBe(false)
  })

  it('rejects a non-positive transfer update amount', () => {
    const result = updateTransferBodySchema.safeParse({ ...base, amount: 0 })
    expect(result.success).toBe(false)
  })
})

describe('refund validator', () => {
  it('requires positive amount', () => {
    const result = createRefundBodySchema.safeParse({
      amount: 0,
      date: '2026-07-29',
    })
    expect(result.success).toBe(false)
  })

  it('accepts valid refund body', () => {
    const result = createRefundBodySchema.safeParse({
      amount: 500,
      date: '2026-07-29',
      title: 'Partial refund',
    })
    expect(result.success).toBe(true)
  })
})

describe('bill refund opt-in validator', () => {
  const bill = {
    direction: 'inward',
    date: '2026-07-30',
    billNumber: 'INW-REFUND-1',
    netAmount: 1000,
    billKind: 'service',
  }

  it('defaults Refund Apply to false', () => {
    const result = createBillBodySchema.parse(bill)
    expect(result.refundApply).toBe(false)
  })

  it('accepts an explicit boolean opt-in', () => {
    const result = createBillBodySchema.parse({ ...bill, refundApply: true })
    expect(result.refundApply).toBe(true)
  })

  it('rejects string checkbox values', () => {
    expect(createBillBodySchema.safeParse({ ...bill, refundApply: 'true' }).success).toBe(false)
  })
})

describe('refund eligibility enforcement', () => {
  it('requires manual and import entries to opt in', () => {
    expect(isRefundEligible('manual', null, { refundApply: false })).toBe(false)
    expect(isRefundEligible('manual', null, { refundApply: true })).toBe(true)
    expect(isRefundEligible('import', null, { refundApply: false })).toBe(false)
    expect(isRefundEligible('import', null, { refundApply: true })).toBe(true)
  })

  it('requires an opted-in bill for bill-linked entries regardless of direction', () => {
    expect(isRefundEligible('bill', null, { refundApply: true })).toBe(false)
    expect(isRefundEligible('bill', { refundApply: false }, { refundApply: true })).toBe(false)
    expect(isRefundEligible('bill', { refundApply: true }, { refundApply: false })).toBe(true)
  })

  it('never allows refund chaining', () => {
    expect(isRefundEligible('refund', null, { refundApply: true })).toBe(false)
  })
})

describe('refundable original detection', () => {
  const base = {
    entryClass: 'operating',
    source: 'manual',
    refundApply: false,
    refundOfEntryId: null,
  }

  it('keeps operating expense structure refundable subject to eligibility', () => {
    expect(isRefundableOriginal({ ...base, entryType: 'debit', flowType: 'expense' })).toBe(true)
    expect(
      isRefundableOriginal({ ...base, refundApply: true, entryType: 'debit', flowType: 'expense' }),
    ).toBe(true)
  })

  it('treats inward bill settlement receipts as refundable', () => {
    expect(
      isRefundableOriginal({
        ...base,
        source: 'bill',
        entryType: 'credit',
        flowType: 'income',
      }),
    ).toBe(true)
  })

  it('allows opted-in manual/import income and ignores opted-out income', () => {
    expect(isRefundableOriginal({ ...base, entryType: 'credit', flowType: 'income' })).toBe(false)
    expect(
      isRefundableOriginal({
        ...base,
        refundApply: true,
        entryType: 'credit',
        flowType: 'income',
      }),
    ).toBe(true)
    expect(
      isRefundableOriginal({
        ...base,
        source: 'import',
        refundApply: true,
        entryType: 'credit',
        flowType: 'income',
      }),
    ).toBe(true)
  })

  it('ignores transfers and refund legs', () => {
    expect(
      isRefundableOriginal({ ...base, entryClass: 'transfer', entryType: 'debit', flowType: null }),
    ).toBe(false)
    expect(
      isRefundableOriginal({
        ...base,
        source: 'refund',
        entryType: 'debit',
        flowType: 'expense',
        refundOfEntryId: 'e1',
      }),
    ).toBe(false)
  })

  it('reverses the original leg so balances stay correct', () => {
    expect(refundLegFor({ entryType: 'debit' })).toEqual({
      entryType: 'credit',
      flowType: 'income',
    })
    expect(refundLegFor({ entryType: 'credit' })).toEqual({
      entryType: 'debit',
      flowType: 'expense',
    })
  })
})
