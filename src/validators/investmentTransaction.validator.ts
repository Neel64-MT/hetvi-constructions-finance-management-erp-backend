import { z } from 'zod'
import { dateOnlySchema, paymentSourceSchema } from './finance.validator.js'

export const createInvestmentTransactionBodySchema = z
  .object({
    date: dateOnlySchema,
    amount: z.coerce.number().finite().positive('Amount must be greater than 0'),
    paymentMode: paymentSourceSchema,
    bankId: z.string().uuid().nullable().optional(),
    referenceNumber: z.string().trim().max(128).nullable().optional(),
    remarks: z.string().trim().max(4000).nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.paymentMode === 'bank' && !val.bankId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select a bank for bank payment',
        path: ['bankId'],
      })
    }
  })

export const updateInvestmentTransactionBodySchema = createInvestmentTransactionBodySchema

export const investmentTransactionParamsSchema = z
  .object({
    id: z.string().uuid('Invalid identifier'),
    transactionId: z.string().uuid('Invalid transaction identifier'),
  })
  .strict()

export type CreateInvestmentTransactionBody = z.infer<
  typeof createInvestmentTransactionBodySchema
>
export type UpdateInvestmentTransactionBody = z.infer<
  typeof updateInvestmentTransactionBodySchema
>
