import { z } from 'zod'
import { entityStatusSchema, masterListQuerySchema } from './common.validator.js'

export const listDistrictsQuerySchema = masterListQuerySchema(['name', 'createdAt', 'status'] as const)

export const createDistrictBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    status: entityStatusSchema.optional(),
  })
  .strict()

export const updateDistrictBodySchema = createDistrictBodySchema.partial().strict()

export const districtStatusBodySchema = z.object({ status: entityStatusSchema }).strict()

export type ListDistrictsQuery = z.infer<typeof listDistrictsQuerySchema>
export type CreateDistrictBody = z.infer<typeof createDistrictBodySchema>
export type UpdateDistrictBody = z.infer<typeof updateDistrictBodySchema>
