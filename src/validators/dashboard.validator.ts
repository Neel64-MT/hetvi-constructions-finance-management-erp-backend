import { z } from 'zod'

/** Dashboard KPIs are point-in-time; reject unknown query keys. */
export const dashboardSummaryQuerySchema = z.object({}).strict()

export type DashboardSummaryQuery = z.infer<typeof dashboardSummaryQuerySchema>
