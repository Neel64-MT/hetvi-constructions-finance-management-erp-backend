import { z } from 'zod'
import { emailSchema, optionalPhoneSchema, paginationSchema, passwordSchema } from './common.validator.js'

export const listUsersQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(200).optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  roleId: z.string().uuid().optional(),
  districtId: z.string().uuid().optional(),
  agencyId: z.string().uuid().optional(),
  sortBy: z.enum(['name', 'email', 'createdAt']).default('name'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
})

export const createUserBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    email: emailSchema,
    password: passwordSchema,
    roleId: z.string().uuid(),
    phone: optionalPhoneSchema,
    districtId: z.string().uuid().optional().nullable(),
    agencyId: z.string().uuid().optional().nullable(),
    isActive: z.boolean().optional(),
  })
  .strict()

export const updateUserBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255).optional(),
    email: emailSchema.optional(),
    password: passwordSchema.optional(),
    roleId: z.string().uuid().optional(),
    phone: optionalPhoneSchema,
    districtId: z.string().uuid().optional().nullable(),
    agencyId: z.string().uuid().optional().nullable(),
    isActive: z.boolean().optional(),
  })
  .strict()

export const userStatusBodySchema = z.object({ isActive: z.boolean() }).strict()

export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>
export type CreateUserBody = z.infer<typeof createUserBodySchema>
export type UpdateUserBody = z.infer<typeof updateUserBodySchema>
