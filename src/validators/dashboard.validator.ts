import { z } from 'zod'
import { dateOnlySchema } from './finance.validator.js'

/** Dashboard KPIs are point-in-time; reject unknown query keys. */
export const dashboardSummaryQuerySchema = z.object({}).strict()

export const dashboardReportRangeQuerySchema = z
  .object({
    fromDate: dateOnlySchema,
    toDate: dateOnlySchema,
    siteId: z.string().min(1).optional(),
  })
  .strict()

export type DashboardSummaryQuery = z.infer<typeof dashboardSummaryQuerySchema>
export type DashboardReportRangeQuery = z.infer<typeof dashboardReportRangeQuerySchema>
