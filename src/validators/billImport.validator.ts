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

export const resolveBillAgenciesBodySchema = z
  .object({
    vendorMappings: z
      .array(
        z.object({
          alias: z.string().trim().min(1).max(255),
          vendorId: z.string().uuid(),
        }),
      )
      .max(100)
      .optional(),
    siteMappings: z
      .array(
        z.object({
          alias: z.string().trim().min(1).max(255),
          siteId: z.string().uuid(),
        }),
      )
      .max(100)
      .optional(),
    /** @deprecated use vendorMappings */
    agencyMappings: z
      .array(
        z.object({
          alias: z.string().trim().min(1).max(255),
          agencyId: z.string().uuid(),
        }),
      )
      .max(100)
      .optional(),
  })
  .strict()
  .refine(
    (b) =>
      (b.vendorMappings?.length ?? 0) > 0 ||
      (b.siteMappings?.length ?? 0) > 0 ||
      (b.agencyMappings?.length ?? 0) > 0,
    { message: 'At least one party or site mapping is required' },
  )

export const createBillImportAgencyBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    districtId: z.string().uuid().optional(),
  })
  .strict()

export type ListImportJobsQuery = z.infer<typeof listImportJobsQuerySchema>
export type ListImportJobRowsQuery = z.infer<typeof listImportJobRowsQuerySchema>
export type RetryImportJobBody = z.infer<typeof retryImportJobBodySchema>
export type ResolveBillAgenciesBody = z.infer<typeof resolveBillAgenciesBodySchema>
export type CreateBillImportAgencyBody = z.infer<typeof createBillImportAgencyBodySchema>
