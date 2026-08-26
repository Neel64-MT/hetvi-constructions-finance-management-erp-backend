import { z } from 'zod'
import {
  amountSchema,
  attachmentKeySchema,
  bankOperationSchema,
  capexOpexSchema,
  dateOnlySchema,
  financeListQuerySchema,
  referenceSchema,
  remarksSchema,
  titleSchema,
} from './finance.validator.js'

export const listBankEntriesQuerySchema = financeListQuerySchema([
  'createdAt',
  'date',
  'amount',
  'title',
] as const)

export const createBankEntryBodySchema = z
  .object({
    operation: bankOperationSchema,
    date: dateOnlySchema,
    title: titleSchema,
    amount: amountSchema,
    bankId: z.string().uuid(),
    categoryId: z.string().uuid().optional(),
    subCategoryIds: z.array(z.string().uuid()).max(50).optional(),
    agencyId: z.string().uuid().optional(),
    districtId: z.string().uuid().optional(),
    vendorId: z.string().uuid().optional(),
    siteId: z.string().uuid().optional(),
    refSiteId: z.string().uuid().optional(),
    reference: referenceSchema,
    notes: remarksSchema,
    capexOpex: capexOpexSchema,
    refundApply: z.boolean().optional(),
    attachmentKey: attachmentKeySchema,
  })
  .strict()

export const updateBankEntryBodySchema = createBankEntryBodySchema
  .omit({ operation: true })
  .partial()
  .extend({
    operation: bankOperationSchema.optional(),
    categoryId: z.string().uuid().nullable().optional(),
    subCategoryIds: z.array(z.string().uuid()).max(50).nullable().optional(),
    siteId: z.string().uuid().nullable().optional(),
    refSiteId: z.string().uuid().nullable().optional(),
  })
  .strict()

export const bulkDeleteBankEntriesBodySchema = z
  .object({ ids: z.array(z.string().uuid()).min(1).max(200) })
  .strict()

export type ListBankEntriesQuery = z.infer<typeof listBankEntriesQuerySchema>
export type CreateBankEntryBody = z.infer<typeof createBankEntryBodySchema>
export type UpdateBankEntryBody = z.infer<typeof updateBankEntryBodySchema>
export type BulkDeleteBankEntriesBody = z.infer<typeof bulkDeleteBankEntriesBodySchema>
