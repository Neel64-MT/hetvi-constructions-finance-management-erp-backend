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
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[0-9]/, 'Password must include a digit')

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
    search: z.string().trim().max(200).optional(),
    status: entityStatusSchema.optional(),
    sortBy: z.enum(sortFields).default(sortFields[0]),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  })
}

export type ListFilterDef = {
  name: string
  schema: z.ZodTypeAny
}

/** Builds a reusable list query schema: pagination + search + sort + optional filters. */
export function createListQuerySchema<T extends [string, ...string[]]>(options: {
  sortFields: T
  defaultSort?: T[number]
  defaultSortOrder?: 'asc' | 'desc'
  filters?: ListFilterDef[]
  includeStatus?: boolean
}) {
  let shape: z.ZodRawShape = {
    ...paginationSchema.shape,
    search: z.string().trim().max(200).optional(),
    sortBy: z
      .enum(options.sortFields)
      .default((options.defaultSort ?? options.sortFields[0]) as T[number]),
    sortOrder: z.enum(['asc', 'desc']).default(options.defaultSortOrder ?? 'asc'),
  }
  if (options.includeStatus) {
    shape = { ...shape, status: entityStatusSchema.optional() }
  }
  for (const filter of options.filters ?? []) {
    shape = { ...shape, [filter.name]: filter.schema }
  }
  return z.object(shape)
}

export { buildOrderBy, buildSkipTake, parseMultiSearch } from '../shared/utils/listQuery.js'
