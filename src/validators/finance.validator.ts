import { z } from 'zod'
import { paginationSchema } from './common.validator.js'

export const amountSchema = z.coerce.number().finite().positive('Amount must be greater than zero')

export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')

export const paymentSourceSchema = z.enum(['bank', 'cash'])

export const entryTypeSchema = z.enum(['credit', 'debit'])

export const bankOperationSchema = z.enum(['deposit', 'withdrawal', 'income', 'expense'])

export const cashOperationSchema = z.enum(['income', 'expense', 'adjustment'])

export const entryClassFilterSchema = z
  .enum(['operating', 'movement', 'transfer', 'adjustment'])
  .optional()

export const flowTypeFilterSchema = z.enum(['income', 'expense']).optional()

export const capexOpexSchema = z.enum(['capex', 'opex', 'other']).optional()

export const remarksSchema = z.string().trim().max(4000).optional()

export const referenceSchema = z.string().trim().max(128).optional()

export const titleSchema = z.string().trim().min(1).max(512)

export function financeListQuerySchema(sortFields: [string, ...string[]]) {
  return paginationSchema.extend({
    search: z.string().trim().max(200).optional(),
    fromDate: dateOnlySchema.optional(),
    toDate: dateOnlySchema.optional(),
    categoryId: z.string().uuid().optional(),
    subCategoryId: z.string().uuid().optional(),
    agencyId: z.string().uuid().optional(),
    districtId: z.string().uuid().optional(),
    bankId: z.string().uuid().optional(),
    siteId: z.string().uuid().optional(),
    refSiteId: z.string().uuid().optional(),
    vendorId: z.string().uuid().optional(),
    entryClass: entryClassFilterSchema,
    capexOpex: capexOpexSchema,
    flowType: flowTypeFilterSchema,
    entryType: entryTypeSchema.optional(),
    paymentSource: paymentSourceSchema.optional(),
    sortBy: z.enum(sortFields).default(sortFields[0]),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
    export: z.enum(['csv']).optional(),
  })
}

export const attachmentKeySchema = z.string().trim().max(512).optional()
