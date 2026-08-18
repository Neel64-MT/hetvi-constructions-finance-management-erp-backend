import { z } from 'zod'
import { paginationSchema } from './common.validator.js'
import { dateOnlySchema, paymentSourceSchema } from './finance.validator.js'

export const investmentStatusSchema = z.enum(['active', 'completed', 'profit_running'])

export const listInvestmentsQuerySchema = paginationSchema
  .extend({
    search: z.string().trim().max(200).optional(),
    investorId: z.string().uuid().optional(),
    status: investmentStatusSchema.optional(),
    fromDate: dateOnlySchema.optional(),
    toDate: dateOnlySchema.optional(),
    sortBy: z
      .enum([
        'date',
        'createdAt',
        'investmentAmount',
        'pendingAmount',
        'profitAmount',
        'status',
      ])
      .default('date'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()

const investmentBodyBase = z
  .object({
    investorId: z.string().uuid(),
    investmentAmount: z.coerce.number().finite().positive('Investment amount must be greater than 0'),
    tentativeDealPercent: z.coerce.number().finite().min(0).optional().default(0),
    fundingMode: paymentSourceSchema,
    bankId: z.string().uuid().nullable().optional(),
    notes: z.string().trim().max(4000).nullable().optional(),
    date: dateOnlySchema,
    endDate: dateOnlySchema.nullable().optional(),
  })
  .strict()

function refineFundingAndDates(
  val: {
    fundingMode: 'bank' | 'cash'
    bankId?: string | null
    date?: string
    endDate?: string | null
  },
  ctx: z.RefinementCtx,
) {
  if (val.fundingMode === 'bank' && !val.bankId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Select a bank for bank funding',
      path: ['bankId'],
    })
  }
  if (val.date && val.endDate && val.endDate < val.date) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'End date must be on or after start date',
      path: ['endDate'],
    })
  }
}

export const createInvestmentBodySchema = investmentBodyBase.superRefine(refineFundingAndDates)

export const updateInvestmentBodySchema = investmentBodyBase
  .partial()
  .extend({
    investorId: z.string().uuid().optional(),
    investmentAmount: z.coerce
      .number()
      .finite()
      .positive('Investment amount must be greater than 0')
      .optional(),
    tentativeDealPercent: z.coerce.number().finite().min(0).optional(),
    fundingMode: paymentSourceSchema.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.fundingMode === 'bank' && val.bankId === undefined) {
      // bankId may already be set on the record; only require when explicitly clearing
    }
    if (val.fundingMode === 'bank' && val.bankId === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select a bank for bank funding',
        path: ['bankId'],
      })
    }
    if (val.date && val.endDate && val.endDate < val.date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'End date must be on or after start date',
        path: ['endDate'],
      })
    }
  })

export type ListInvestmentsQuery = z.infer<typeof listInvestmentsQuerySchema>
export type CreateInvestmentBody = z.infer<typeof createInvestmentBodySchema>
export type UpdateInvestmentBody = z.infer<typeof updateInvestmentBodySchema>
