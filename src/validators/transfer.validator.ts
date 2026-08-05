import { z } from 'zod'
import { amountSchema, dateOnlySchema, referenceSchema, remarksSchema, titleSchema } from './finance.validator.js'

export const createTransferBodySchema = z
  .object({
    bankId: z.string().uuid(),
    vendorId: z.string().uuid().nullable().optional(),
    amount: amountSchema,
    date: dateOnlySchema,
    title: titleSchema.optional(),
    reference: referenceSchema,
    notes: remarksSchema,
  })
  .strict()

export const createBankToBankBodySchema = z
  .object({
    fromBankId: z.string().uuid(),
    toBankId: z.string().uuid(),
    amount: amountSchema,
    date: dateOnlySchema,
    title: titleSchema.optional(),
    reference: referenceSchema,
    notes: remarksSchema,
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.fromBankId === val.toBankId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Source and destination bank must be different',
        path: ['toBankId'],
      })
    }
  })

export const createBankToPartnerBodySchema = z
  .object({
    bankId: z.string().uuid(),
    partnerId: z.string().uuid(),
    amount: amountSchema,
    date: dateOnlySchema,
    title: titleSchema.optional(),
    reference: referenceSchema,
    notes: remarksSchema,
  })
  .strict()

export const createPartnerToCashBodySchema = z
  .object({
    partnerId: z.string().uuid(),
    parentTransferId: z.string().uuid(),
    amount: amountSchema,
    date: dateOnlySchema,
    title: titleSchema.optional(),
    reference: referenceSchema,
    notes: remarksSchema,
  })
  .strict()

export const updateTransferBodySchema = z
  .object({
    amount: amountSchema,
    date: dateOnlySchema,
    title: titleSchema,
    vendorId: z.string().uuid().nullable().optional(),
    reference: referenceSchema,
    notes: remarksSchema,
  })
  .strict()

export const listOpenBankToPartnerQuerySchema = z
  .object({
    partnerId: z.string().uuid(),
  })
  .strict()

export type CreateTransferBody = z.infer<typeof createTransferBodySchema>
export type CreateBankToBankBody = z.infer<typeof createBankToBankBodySchema>
export type CreateBankToPartnerBody = z.infer<typeof createBankToPartnerBodySchema>
export type CreatePartnerToCashBody = z.infer<typeof createPartnerToCashBodySchema>
export type UpdateTransferBody = z.infer<typeof updateTransferBodySchema>
export type ListOpenBankToPartnerQuery = z.infer<typeof listOpenBankToPartnerQuerySchema>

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
