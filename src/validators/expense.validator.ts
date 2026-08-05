import { z } from 'zod'
import {
  amountSchema,
  dateOnlySchema,
  financeListQuerySchema,
  paymentSourceSchema,
  referenceSchema,
  remarksSchema,
  titleSchema,
} from './finance.validator.js'

export const listExpenseQuerySchema = financeListQuerySchema([
  'date',
  'createdAt',
  'amount',
  'title',
] as const)

const expenseBodyBase = z
  .object({
    date: dateOnlySchema,
    title: titleSchema,
    amount: amountSchema,
    paymentSource: paymentSourceSchema,
    bankId: z.string().uuid().optional(),
    categoryId: z.string().uuid().optional(),
    subCategoryId: z.string().uuid().optional(),
    reference: referenceSchema,
    remarks: remarksSchema,
  })
  .strict()

export const createExpenseBodySchema = expenseBodyBase.superRefine((val, ctx) => {
  if (val.paymentSource === 'bank' && !val.bankId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'bankId is required when paymentSource is bank',
      path: ['bankId'],
    })
  }
})

export const updateExpenseBodySchema = expenseBodyBase.partial().strict()

export type ListExpenseQuery = z.infer<typeof listExpenseQuerySchema>
export type CreateExpenseBody = z.infer<typeof createExpenseBodySchema>
export type UpdateExpenseBody = z.infer<typeof updateExpenseBodySchema>
