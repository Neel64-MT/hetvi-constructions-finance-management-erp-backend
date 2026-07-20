import { z } from 'zod'
import { paginationSchema } from './common.validator.js'

export const entityStatusSchema = z.enum(['active', 'inactive'])

export const listBanksQuerySchema = paginationSchema.extend({
  search: z.string().trim().optional(),
  status: entityStatusSchema.optional(),
  sortBy: z.enum(['name', 'createdAt', 'openingBalance']).default('name'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
})

export const createBankBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    accountNumber: z.string().trim().min(1).max(64),
    ifsc: z.string().trim().min(1).max(16),
    branchAddress: z.string().trim().max(2000).optional().default(''),
    openingBalance: z.coerce.number().finite().default(0),
    ccLimit: z.coerce.number().finite().optional(),
    notes: z.string().trim().max(4000).optional(),
    status: entityStatusSchema.optional(),
  })
  .strict()

export const updateBankBodySchema = createBankBodySchema.partial().strict()

export const bankStatusBodySchema = z.object({ status: entityStatusSchema }).strict()

export type ListBanksQuery = z.infer<typeof listBanksQuerySchema>
export type CreateBankBody = z.infer<typeof createBankBodySchema>
export type UpdateBankBody = z.infer<typeof updateBankBodySchema>
