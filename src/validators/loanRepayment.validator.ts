import { z } from 'zod'
import { dateOnlySchema, paymentSourceSchema } from './finance.validator.js'

function refinePaidSplit(
  val: {
    paidAmount: number
    principalPaid: number
    interestPaid: number
    paymentMode: 'bank' | 'cash'
    bankId?: string | null
  },
  ctx: z.RefinementCtx,
) {
  const sum = Math.round((val.principalPaid + val.interestPaid + Number.EPSILON) * 100) / 100
  const paid = Math.round((val.paidAmount + Number.EPSILON) * 100) / 100
  if (Math.abs(sum - paid) > 0.001) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Principal paid + interest paid must equal paid amount',
      path: ['paidAmount'],
    })
  }
  if (val.paymentMode === 'bank' && !val.bankId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Select a bank for bank payment',
      path: ['bankId'],
    })
  }
}

export const createLoanRepaymentBodySchema = z
  .object({
    date: dateOnlySchema,
    paidAmount: z.coerce.number().finite().positive('Paid amount must be greater than 0'),
    principalPaid: z.coerce.number().finite().min(0),
    interestPaid: z.coerce.number().finite().min(0),
    paymentMode: paymentSourceSchema,
    bankId: z.string().uuid().nullable().optional(),
    referenceNumber: z.string().trim().max(128).nullable().optional(),
    remarks: z.string().trim().max(4000).nullable().optional(),
  })
  .strict()
  .superRefine(refinePaidSplit)

export const updateLoanRepaymentBodySchema = createLoanRepaymentBodySchema

export const loanRepaymentParamsSchema = z
  .object({
    id: z.string().uuid('Invalid identifier'),
    repaymentId: z.string().uuid('Invalid repayment identifier'),
  })
  .strict()

export type CreateLoanRepaymentBody = z.infer<typeof createLoanRepaymentBodySchema>
export type UpdateLoanRepaymentBody = z.infer<typeof updateLoanRepaymentBodySchema>
