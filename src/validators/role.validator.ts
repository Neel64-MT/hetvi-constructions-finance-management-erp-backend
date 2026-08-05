import { z } from 'zod'
import { paginationSchema, roleActiveFilterSchema } from './common.validator.js'

export const listRolesQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(200).optional(),
  status: roleActiveFilterSchema,
  sortBy: z.enum(['name', 'code', 'createdAt']).default('name'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
})

export const createRoleBodySchema = z
  .object({
    name: z.string().trim().min(1).max(128),
    code: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-z][a-z0-9_]*$/, 'Code must be lowercase alphanumeric with underscores')
      .optional(),
    description: z.string().trim().max(4000).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()

export const updateRoleBodySchema = createRoleBodySchema
  .omit({ code: true })
  .partial()
  .extend({
    description: z.string().trim().max(4000).nullable().optional(),
  })
  .strict()

export const roleStatusBodySchema = z.object({ isActive: z.boolean() }).strict()

export type ListRolesQuery = z.infer<typeof listRolesQuerySchema>
export type CreateRoleBody = z.infer<typeof createRoleBodySchema>
export type UpdateRoleBody = z.infer<typeof updateRoleBodySchema>
