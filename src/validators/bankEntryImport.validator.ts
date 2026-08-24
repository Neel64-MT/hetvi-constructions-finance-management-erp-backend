import { z } from 'zod'
import { paginationSchema } from './common.validator.js'

export const listImportJobsQuerySchema = paginationSchema.extend({
  status: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined,
    ),
})

export const listImportJobRowsQuerySchema = paginationSchema.extend({
  status: z.enum(['success', 'skipped', 'failed']).optional(),
})

export const retryImportJobBodySchema = z
  .object({
    mode: z.enum(['failed_only', 'full']).default('failed_only'),
  })
  .strict()

export const importJobIdParamSchema = z.object({
  jobId: z.string().uuid(),
})

export const resolveBanksBodySchema = z
  .object({
    mappings: z
      .array(
        z.object({
          alias: z.string().trim().min(1).max(255),
          bankId: z.string().uuid(),
        }),
      )
      .min(1)
      .max(100),
  })
  .strict()

export const resolveVendorsBodySchema = z
  .object({
    mappings: z
      .array(
        z.object({
          alias: z.string().trim().min(1).max(255),
          vendorId: z.string().uuid(),
        }),
      )
      .max(200)
      .default([]),
    secondarySiteMappings: z
      .array(
        z.object({
          alias: z.string().trim().min(1).max(255),
          secondarySiteId: z.string().uuid(),
        }),
      )
      .max(200)
      .optional(),
    investorMappings: z
      .array(
        z.object({
          alias: z.string().trim().min(1).max(255),
          investorId: z.string().uuid(),
        }),
      )
      .max(200)
      .optional(),
  })
  .strict()
  .refine(
    (v) =>
      (v.mappings?.length ?? 0) +
        (v.secondarySiteMappings?.length ?? 0) +
        (v.investorMappings?.length ?? 0) >
      0,
    { message: 'At least one mapping is required' },
  )

export const resolveCategoriesBodySchema = z
  .object({
    categoryMappings: z
      .array(
        z.object({
          alias: z.string().trim().max(255),
          categoryId: z.string().uuid(),
        }),
      )
      .max(200)
      .default([]),
    subCategoryMappings: z
      .array(
        z.object({
          particularAlias: z.string().trim().max(255),
          alias: z.string().trim().max(255),
          categoryId: z.string().uuid(),
          subCategoryId: z.string().uuid(),
        }),
      )
      .max(500)
      .default([]),
  })
  .strict()
  .refine(
    (v) => (v.categoryMappings?.length ?? 0) + (v.subCategoryMappings?.length ?? 0) > 0,
    { message: 'At least one mapping is required' },
  )

export type ListImportJobsQuery = z.infer<typeof listImportJobsQuerySchema>
export type ListImportJobRowsQuery = z.infer<typeof listImportJobRowsQuerySchema>
export type RetryImportJobBody = z.infer<typeof retryImportJobBodySchema>
export type ResolveBanksBody = z.infer<typeof resolveBanksBodySchema>
export type ResolveVendorsBody = z.infer<typeof resolveVendorsBodySchema>
export type ResolveCategoriesBody = z.infer<typeof resolveCategoriesBodySchema>
