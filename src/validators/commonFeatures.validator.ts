import { z } from 'zod'
import { createListQuerySchema } from './common.validator.js'

export const exportFormatSchema = z.enum(['csv', 'excel', 'pdf'])

export const exportBodySchema = z
  .object({
    format: exportFormatSchema,
    filename: z.string().trim().min(1).max(128).optional(),
    title: z.string().trim().max(128).optional(),
    resource: z.string().trim().min(1).max(64).optional(),
    filters: z.record(z.unknown()).optional(),
    columns: z
      .array(
        z.object({
          key: z.string().min(1).max(64),
          header: z.string().min(1).max(128),
          width: z.number().int().positive().max(100).optional(),
        }),
      )
      .min(1)
      .max(50)
      .optional(),
    rows: z.array(z.record(z.unknown())).max(10_000).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (!val.resource && (!val.columns || !val.rows)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide resource or columns+rows',
      })
    }
  })

export type ExportBody = z.infer<typeof exportBodySchema>

export const importQuerySchema = z.object({
  dryRun: z
    .union([z.literal('true'), z.literal('false'), z.literal('1'), z.literal('0')])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
})

export const importResourceParamSchema = z.object({
  resource: z.string().trim().min(1).max(64),
})

export const globalSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(100),
  types: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? v
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : undefined,
    ),
  limit: z.coerce.number().int().min(1).max(20).default(8),
})

export type GlobalSearchQuery = z.infer<typeof globalSearchQuerySchema>

export const listAuditLogsQuerySchema = createListQuerySchema({
  sortFields: ['createdAt', 'action'],
  defaultSort: 'createdAt',
  defaultSortOrder: 'desc',
  filters: [
    { name: 'actorUserId', schema: z.string().uuid().optional() },
    { name: 'action', schema: z.string().trim().max(128).optional() },
    { name: 'resourceType', schema: z.string().trim().max(128).optional() },
    { name: 'resourceId', schema: z.string().uuid().optional() },
    { name: 'fromDate', schema: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() },
    { name: 'toDate', schema: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() },
  ],
})

export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>

export const listActivityLogsQuerySchema = createListQuerySchema({
  sortFields: ['createdAt', 'action'],
  defaultSort: 'createdAt',
  defaultSortOrder: 'desc',
  filters: [
    { name: 'category', schema: z.enum(['user', 'api', 'system']).optional() },
    { name: 'actorUserId', schema: z.string().uuid().optional() },
    { name: 'action', schema: z.string().trim().max(128).optional() },
    { name: 'module', schema: z.string().trim().max(64).optional() },
    { name: 'fromDate', schema: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() },
    { name: 'toDate', schema: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() },
  ],
})

export type ListActivityLogsQuery = z.infer<typeof listActivityLogsQuerySchema>

export const listNotificationsQuerySchema = createListQuerySchema({
  sortFields: ['createdAt'],
  defaultSort: 'createdAt',
  defaultSortOrder: 'desc',
  filters: [
    { name: 'status', schema: z.enum(['pending', 'sent', 'failed', 'read']).optional() },
    { name: 'channel', schema: z.enum(['in_app', 'email', 'sms', 'push']).optional() },
  ],
})

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>

export const sendNotificationBodySchema = z
  .object({
    userId: z.string().uuid(),
    channel: z.enum(['in_app', 'email', 'sms', 'push']).default('in_app'),
    templateKey: z.string().trim().min(1).max(128).optional(),
    title: z.string().trim().min(1).max(512).optional(),
    body: z.string().trim().min(1).max(10_000).optional(),
    data: z.record(z.unknown()).optional(),
    payload: z.record(z.unknown()).optional(),
  })
  .strict()

export type SendNotificationBody = z.infer<typeof sendNotificationBodySchema>

export const uploadModuleQuerySchema = z.object({
  module: z.string().trim().max(64).optional(),
})
