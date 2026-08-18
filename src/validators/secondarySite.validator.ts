import { z } from 'zod'
import { entityStatusSchema, masterListQuerySchema } from './common.validator.js'

export const listSecondarySitesQuerySchema = masterListQuerySchema([
  'name',
  'createdAt',
  'status',
] as const).extend({
  siteId: z.string().uuid().optional(),
})

export const createSecondarySiteBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    siteId: z.string().uuid(),
    status: entityStatusSchema.optional(),
  })
  .strict()

export const updateSecondarySiteBodySchema = createSecondarySiteBodySchema.partial().strict()

export const secondarySiteStatusBodySchema = z.object({ status: entityStatusSchema }).strict()

export type ListSecondarySitesQuery = z.infer<typeof listSecondarySitesQuerySchema>
export type CreateSecondarySiteBody = z.infer<typeof createSecondarySiteBodySchema>
export type UpdateSecondarySiteBody = z.infer<typeof updateSecondarySiteBodySchema>
