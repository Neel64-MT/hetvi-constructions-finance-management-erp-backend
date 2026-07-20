import { z } from 'zod'

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
})

export type PaginationQuery = z.infer<typeof paginationSchema>

export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid identifier'),
})

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'Required')
  .max(255)
  .email('Enter a valid email')
  .transform((v) => v.toLowerCase())

export const passwordSchema = z
  .string()
  .min(1, 'Required')
  .min(6, 'Password must be at least 6 characters')
  .max(128)

export const entityStatusSchema = z.enum(['active', 'inactive'])

export const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Enter a valid phone number')
  .max(32)
  .regex(/^[+]?[\d\s()-]+$/, 'Enter a valid phone number')

export const optionalPhoneSchema = phoneSchema.optional().or(z.literal('').transform(() => undefined))

export const roleActiveFilterSchema = z.enum(['active', 'inactive']).optional()

export function masterListQuerySchema(sortFields: [string, ...string[]]) {
  return paginationSchema.extend({
    search: z.string().trim().optional(),
    status: entityStatusSchema.optional(),
    sortBy: z.enum(sortFields).default(sortFields[0]),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  })
}
