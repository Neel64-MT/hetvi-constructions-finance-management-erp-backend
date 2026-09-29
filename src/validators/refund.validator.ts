import { z } from 'zod'
import { amountSchema, dateOnlySchema, referenceSchema, remarksSchema, titleSchema } from './finance.validator.js'

export const createRefundBodySchema = z
  .object({
    amount: amountSchema,
    date: dateOnlySchema,
    title: titleSchema.optional(),
    reference: referenceSchema,
    remarks: remarksSchema,
  })
  .strict()

export type CreateRefundBody = z.infer<typeof createRefundBodySchema>
