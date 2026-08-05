import { z } from 'zod'
import { paginationSchema } from './common.validator.js'
import { dateOnlySchema } from './finance.validator.js'
import { investmentStatusSchema } from './investment.validator.js'

export const investmentReportFilterSchema = z
  .object({
    fromDate: dateOnlySchema.optional(),
    toDate: dateOnlySchema.optional(),
    investorId: z.string().uuid().optional(),
    status: investmentStatusSchema.optional(),
  })
  .strict()

export const investmentReportListQuerySchema = paginationSchema
  .merge(investmentReportFilterSchema)
  .extend({
    sortBy: z
      .enum(['date', 'createdAt', 'investmentAmount', 'pendingAmount', 'profitAmount', 'status'])
      .default('date'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()

export const investmentTransactionReportQuerySchema = paginationSchema
  .merge(investmentReportFilterSchema)
  .extend({
    sortBy: z.enum(['date', 'createdAt', 'amount']).default('date'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()

export type InvestmentReportFilter = z.infer<typeof investmentReportFilterSchema>
export type InvestmentReportListQuery = z.infer<typeof investmentReportListQuerySchema>
export type InvestmentTransactionReportQuery = z.infer<
  typeof investmentTransactionReportQuerySchema
>
