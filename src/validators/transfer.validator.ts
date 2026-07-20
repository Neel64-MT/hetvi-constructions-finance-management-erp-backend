import { z } from 'zod'
import { amountSchema, dateOnlySchema, referenceSchema, remarksSchema, titleSchema } from './finance.validator.js'

export const createTransferBodySchema = z
  .object({
    bankId: z.string().uuid(),
    amount: amountSchema,
    date: dateOnlySchema,
    title: titleSchema.optional(),
    reference: referenceSchema,
    notes: remarksSchema,
  })
  .strict()

export type CreateTransferBody = z.infer<typeof createTransferBodySchema>

export const patchBankOpeningBalanceSchema = z
  .object({
    openingBalance: z.coerce.number().finite(),
  })
  .strict()

export const patchCashOpeningBalanceSchema = z
  .object({
    openingCashBalance: z.coerce.number().finite(),
  })
  .strict()
