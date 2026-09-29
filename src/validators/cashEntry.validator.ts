import { z } from 'zod'
import {
  amountSchema,
  attachmentKeySchema,
  capexOpexSchema,
  cashOperationSchema,
  dateOnlySchema,
  entryTypeSchema,
  financeListQuerySchema,
  referenceSchema,
  remarksSchema,
  titleSchema,
} from './finance.validator.js'

export const listCashEntriesQuerySchema = financeListQuerySchema([
  'createdAt',
  'date',
  'amount',
  'title',
] as const)

const cashEntryBodyBase = z
  .object({
    operation: cashOperationSchema,
    entryType: entryTypeSchema.optional(),
    date: dateOnlySchema,
    title: titleSchema,
    amount: amountSchema,
    categoryId: z.string().uuid().optional(),
    subCategoryIds: z.array(z.string().uuid()).max(50).optional(),
    agencyId: z.string().uuid().optional(),
    districtId: z.string().uuid().optional(),
    siteId: z.string().uuid().optional(),
    refSiteId: z.string().uuid().optional(),
    vendorId: z.string().uuid().optional(),
    paymentByEmployeeId: z.string().uuid().optional(),
    reference: referenceSchema,
    notes: remarksSchema,
    capexOpex: capexOpexSchema,
    refundApply: z.boolean().optional(),
    attachmentKey: attachmentKeySchema,
  })
  .strict()

export const createCashEntryBodySchema = cashEntryBodyBase.superRefine((val, ctx) => {
  if (val.operation === 'adjustment' && !val.entryType) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'entryType is required for adjustment',
      path: ['entryType'],
    })
  }
})

export const updateCashEntryBodySchema = cashEntryBodyBase
  .omit({ operation: true })
  .partial()
  .extend({
    operation: cashOperationSchema.optional(),
    categoryId: z.string().uuid().nullable().optional(),
    subCategoryIds: z.array(z.string().uuid()).max(50).nullable().optional(),
    refSiteId: z.string().uuid().nullable().optional(),
  })
  .strict()

export const bulkDeleteCashEntriesBodySchema = z
  .object({ ids: z.array(z.string().uuid()).min(1).max(200) })
  .strict()

export type ListCashEntriesQuery = z.infer<typeof listCashEntriesQuerySchema>
export type CreateCashEntryBody = z.infer<typeof createCashEntryBodySchema>
export type UpdateCashEntryBody = z.infer<typeof updateCashEntryBodySchema>
export type BulkDeleteCashEntriesBody = z.infer<typeof bulkDeleteCashEntriesBodySchema>
