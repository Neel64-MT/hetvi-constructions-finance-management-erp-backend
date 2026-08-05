import { z } from 'zod'
import { entityStatusSchema, masterListQuerySchema } from './common.validator.js'

export const listSubCategoriesQuerySchema = masterListQuerySchema([
  'name',
  'createdAt',
  'status',
] as const).extend({
  categoryId: z.string().uuid().optional(),
})

export const createSubCategoryBodySchema = z
  .object({
    categoryId: z.string().uuid(),
    name: z.string().trim().min(1).max(255),
    status: entityStatusSchema.optional(),
  })
  .strict()

export const updateSubCategoryBodySchema = createSubCategoryBodySchema.partial().strict()

export const subCategoryStatusBodySchema = z.object({ status: entityStatusSchema }).strict()

export type ListSubCategoriesQuery = z.infer<typeof listSubCategoriesQuerySchema>
export type CreateSubCategoryBody = z.infer<typeof createSubCategoryBodySchema>
export type UpdateSubCategoryBody = z.infer<typeof updateSubCategoryBodySchema>
