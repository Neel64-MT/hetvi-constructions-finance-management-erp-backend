import { z } from 'zod'
import { entityStatusSchema, masterListQuerySchema } from './common.validator.js'

export { entityStatusSchema }

export const listBanksQuerySchema = masterListQuerySchema([
  'name',
  'createdAt',
  'openingBalance',
] as const)

export const createBankBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    accountName: z.string().trim().max(255).optional().default(''),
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
