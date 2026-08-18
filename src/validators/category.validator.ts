import { z } from 'zod'
import { entityStatusSchema, masterListQuerySchema } from './common.validator.js'

export const listCategoriesQuerySchema = masterListQuerySchema(['name', 'createdAt', 'status'] as const)

export const createCategoryBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    status: entityStatusSchema.optional(),
  })
  .strict()

export const updateCategoryBodySchema = createCategoryBodySchema.partial().strict()

export const categoryStatusBodySchema = z.object({ status: entityStatusSchema }).strict()

export type ListCategoriesQuery = z.infer<typeof listCategoriesQuerySchema>
export type CreateCategoryBody = z.infer<typeof createCategoryBodySchema>
export type UpdateCategoryBody = z.infer<typeof updateCategoryBodySchema>
