import { z } from 'zod'
import { paginationSchema } from './common.validator.js'

const masterMappingSchema = z.object({
  alias: z.string().trim().min(1).max(255),
})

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

export const resolveMastersBodySchema = z
  .object({
    siteMappings: z
      .array(masterMappingSchema.extend({ siteId: z.string().uuid() }))
      .max(100)
      .optional(),
    secondarySiteMappings: z
      .array(masterMappingSchema.extend({ secondarySiteId: z.string().uuid() }))
      .max(100)
      .optional(),
    vendorMappings: z
      .array(masterMappingSchema.extend({ vendorId: z.string().uuid() }))
      .max(100)
      .optional(),
    employeeMappings: z
      .array(masterMappingSchema.extend({ employeeId: z.string().uuid() }))
      .max(100)
      .optional(),
    investorMappings: z
      .array(masterMappingSchema.extend({ investorId: z.string().uuid() }))
      .max(100)
      .optional(),
  })
  .strict()
  .refine(
    (v) =>
      (v.siteMappings?.length ?? 0) +
        (v.secondarySiteMappings?.length ?? 0) +
        (v.vendorMappings?.length ?? 0) +
        (v.employeeMappings?.length ?? 0) +
        (v.investorMappings?.length ?? 0) >
      0,
    { message: 'At least one mapping is required' },
  )

export const createCashMasterBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
  })
  .strict()

export const createCashSiteBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    parentSiteId: z.string().uuid().optional().nullable(),
  })
  .strict()

export const createCashSecondarySiteBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    siteId: z.string().uuid(),
  })
  .strict()

export type ListImportJobsQuery = z.infer<typeof listImportJobsQuerySchema>
export type ListImportJobRowsQuery = z.infer<typeof listImportJobRowsQuerySchema>
export type RetryImportJobBody = z.infer<typeof retryImportJobBodySchema>
export type ResolveMastersBody = z.infer<typeof resolveMastersBodySchema>
export type CreateCashMasterBody = z.infer<typeof createCashMasterBodySchema>
export type CreateCashSiteBody = z.infer<typeof createCashSiteBodySchema>
export type CreateCashSecondarySiteBody = z.infer<typeof createCashSecondarySiteBodySchema>
