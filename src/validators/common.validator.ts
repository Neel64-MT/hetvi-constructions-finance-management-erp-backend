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
