import { z } from 'zod'
import { paginationSchema } from './common.validator.js'
import { dateOnlySchema } from './finance.validator.js'
import { billDirectionSchema, billStatusSchema } from './bill.validator.js'

export const billReportFilterSchema = z
  .object({
    direction: billDirectionSchema.optional().default('inward'),
    fromDate: dateOnlySchema.optional(),
    toDate: dateOnlySchema.optional(),
    agencyId: z.string().uuid().optional(),
    districtId: z.string().uuid().optional(),
    siteName: z.string().trim().min(1).max(255).optional(),
  })
  .strict()

export const billReportListQuerySchema = billReportFilterSchema
  .merge(paginationSchema)
  .extend({
    status: billStatusSchema.optional(),
    sortBy: z.enum(['createdAt', 'date', 'billNumber', 'netAmount', 'remainingAmount']).default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()

export type BillReportFilter = z.infer<typeof billReportFilterSchema>
export type BillReportListQuery = z.infer<typeof billReportListQuerySchema>
