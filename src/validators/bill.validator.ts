import { z } from 'zod'
import { paginationSchema } from './common.validator.js'
import { dateOnlySchema } from './finance.validator.js'

export const billDirectionSchema = z.enum(['inward', 'outward'])
export const billKindSchema = z.enum(['purchase', 'service'])
export const billStatusSchema = z.enum(['open', 'partial', 'closed'])

const percentSchema = z.coerce.number().finite().min(0)

const optionalMoneySchema = z.coerce.number().finite().optional()

export const listBillsQuerySchema = paginationSchema
  .extend({
    search: z.string().trim().max(200).optional(),
    direction: billDirectionSchema.optional(),
    fromDate: dateOnlySchema.optional(),
    toDate: dateOnlySchema.optional(),
    agencyId: z.string().uuid().optional(),
    districtId: z.string().uuid().optional(),
    billKind: billKindSchema.optional(),
    status: billStatusSchema.optional(),
    sortBy: z.enum(['date', 'createdAt', 'billNumber', 'netAmount', 'remainingAmount']).default('date'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()

const billBodyBase = z
  .object({
    direction: billDirectionSchema.optional().default('inward'),
    date: dateOnlySchema,
    billNumber: z.string().trim().min(1).max(128),
    reference: z.string().trim().max(128).optional(),
    agencyId: z.string().uuid().nullable().optional(),
    districtId: z.string().uuid().nullable().optional(),
    siteName: z.string().trim().max(255).nullable().optional(),
    itemName: z.string().trim().max(255).nullable().optional(),
    netAmount: z.coerce.number().finite().positive('Net amount must be greater than zero'),
    gstPercent: percentSchema.optional().default(0),
    commissionPercent: percentSchema.optional().default(0),
    tdsPercent: percentSchema.optional().default(0),
    billKind: billKindSchema,
    notes: z.string().trim().max(4000).nullable().optional(),
    // Optional client-derived amounts for tolerance check
    gstAmount: optionalMoneySchema,
    totalAmount: optionalMoneySchema,
    commissionAmount: optionalMoneySchema,
    tdsAmount: optionalMoneySchema,
    initialDueAmount: optionalMoneySchema,
  })
  .strict()

export const createBillBodySchema = billBodyBase.superRefine((val, ctx) => {
  if (val.billKind === 'purchase' && (val.tdsPercent ?? 0) > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'TDS is only allowed for service bills',
      path: ['tdsPercent'],
    })
  }
})

export const updateBillBodySchema = billBodyBase
  .partial()
  .extend({
    billKind: billKindSchema.optional(),
    netAmount: z.coerce.number().finite().positive('Net amount must be greater than zero').optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.billKind === 'purchase' && val.tdsPercent !== undefined && val.tdsPercent > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'TDS is only allowed for service bills',
        path: ['tdsPercent'],
      })
    }
  })

export type ListBillsQuery = z.infer<typeof listBillsQuerySchema>
export type CreateBillBody = z.infer<typeof createBillBodySchema>
export type UpdateBillBody = z.infer<typeof updateBillBodySchema>
