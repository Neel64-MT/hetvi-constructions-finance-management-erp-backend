import { z } from 'zod'
import { entityStatusSchema, masterListQuerySchema } from './common.validator.js'

export const listSitesQuerySchema = masterListQuerySchema([
  'name',
  'createdAt',
  'status',
] as const)

export const createSiteBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    status: entityStatusSchema.optional(),
  })
  .strict()

export const updateSiteBodySchema = createSiteBodySchema.partial().strict()

export const siteStatusBodySchema = z.object({ status: entityStatusSchema }).strict()

export type ListSitesQuery = z.infer<typeof listSitesQuerySchema>
export type CreateSiteBody = z.infer<typeof createSiteBodySchema>
export type UpdateSiteBody = z.infer<typeof updateSiteBodySchema>
