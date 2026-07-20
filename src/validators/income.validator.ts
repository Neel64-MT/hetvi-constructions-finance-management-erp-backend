import { z } from 'zod'
import {
  amountSchema,
  attachmentKeySchema,
  dateOnlySchema,
  financeListQuerySchema,
  paymentSourceSchema,
  referenceSchema,
  remarksSchema,
  titleSchema,
} from './finance.validator.js'

export const listIncomeQuerySchema = financeListQuerySchema([
  'date',
  'createdAt',
  'amount',
  'title',
] as const)

const incomeBodyBase = z
  .object({
    date: dateOnlySchema,
    title: titleSchema,
    amount: amountSchema,
    paymentSource: paymentSourceSchema,
    bankId: z.string().uuid().optional(),
    categoryId: z.string().uuid().optional(),
    subCategoryId: z.string().uuid().optional(),
    agencyId: z.string().uuid().optional(),
    districtId: z.string().uuid().optional(),
    reference: referenceSchema,
    remarks: remarksSchema,
    attachmentKey: attachmentKeySchema,
  })
  .strict()

export const createIncomeBodySchema = incomeBodyBase.superRefine((val, ctx) => {
  if (val.paymentSource === 'bank' && !val.bankId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'bankId is required when paymentSource is bank',
      path: ['bankId'],
    })
  }
})

export const updateIncomeBodySchema = incomeBodyBase.partial().strict()

export type ListIncomeQuery = z.infer<typeof listIncomeQuerySchema>
export type CreateIncomeBody = z.infer<typeof createIncomeBodySchema>
export type UpdateIncomeBody = z.infer<typeof updateIncomeBodySchema>
