import { z } from 'zod'
import { entityStatusSchema, masterListQuerySchema } from './common.validator.js'

export const listAgenciesQuerySchema = masterListQuerySchema(['name', 'createdAt', 'status'] as const).extend({
  districtId: z.string().uuid().optional(),
})

export const createAgencyBodySchema = z
  .object({
    districtId: z.string().uuid().optional().nullable(),
    name: z.string().trim().min(1).max(255),
    status: entityStatusSchema.optional(),
  })
  .strict()

export const updateAgencyBodySchema = createAgencyBodySchema.partial().strict()

export const agencyStatusBodySchema = z.object({ status: entityStatusSchema }).strict()

export type ListAgenciesQuery = z.infer<typeof listAgenciesQuerySchema>
export type CreateAgencyBody = z.infer<typeof createAgencyBodySchema>
export type UpdateAgencyBody = z.infer<typeof updateAgencyBodySchema>
