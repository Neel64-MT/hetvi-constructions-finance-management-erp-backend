import { z } from 'zod'
import { dateOnlySchema, paymentSourceSchema } from './finance.validator.js'

export const createSettlementBodySchema = z
  .object({
    date: dateOnlySchema,
    title: z.string().trim().max(512).optional().default(''),
    amount: z.coerce.number().finite().positive('Amount must be greater than 0'),
    mode: paymentSourceSchema,
    bankId: z.string().uuid().nullable().optional(),
    notes: z.string().trim().max(4000).nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.mode === 'bank' && !val.bankId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select a bank for bank settlement',
        path: ['bankId'],
      })
    }
  })

export const updateSettlementBodySchema = createSettlementBodySchema

export const billSettlementParamsSchema = z
  .object({
    id: z.string().uuid('Invalid identifier'),
    settlementId: z.string().uuid('Invalid settlement identifier'),
  })
  .strict()

export type CreateSettlementBody = z.infer<typeof createSettlementBodySchema>
export type UpdateSettlementBody = z.infer<typeof updateSettlementBodySchema>
