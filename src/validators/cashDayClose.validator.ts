import { z } from 'zod'
import { dateOnlySchema } from './finance.validator.js'
import { paginationSchema } from './common.validator.js'

export const listCashDailyBalancesQuerySchema = paginationSchema

export const cashDailyBalanceDateParamSchema = z.object({
  date: dateOnlySchema,
})

export const closeCashDayBodySchema = z
  .object({
    /** YYYY-MM-DD to close; omit to close "today" in Asia/Kolkata */
    date: dateOnlySchema.optional(),
  })
  .strict()

export type CloseCashDayBody = z.infer<typeof closeCashDayBodySchema>
