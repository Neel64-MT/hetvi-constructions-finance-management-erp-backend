import { z } from 'zod'
import {
  emailSchema,
  entityStatusSchema,
  masterListQuerySchema,
  phoneSchema,
} from './common.validator.js'

export const listInvestorsQuerySchema = masterListQuerySchema([
  'name',
  'createdAt',
  'phone',
  'status',
])
  .extend({
    // Dropdown hydration (import mapping, investment forms) requests up to 200.
    limit: z.coerce.number().int().min(1).max(200).default(20),
  })
  .strict()

const optionalEmailSchema = z
  .union([emailSchema, z.literal('')])
  .optional()
  .transform((v) => (v ? v : undefined))

const nullableEmailSchema = z
  .union([emailSchema, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null))

export const createInvestorBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Investor name is required').max(255),
    phone: phoneSchema.refine((v) => v.replace(/\D/g, '').length >= 10, {
      message: 'Phone must have at least 10 digits',
    }),
    email: optionalEmailSchema,
    address: z.string().trim().max(4000).nullable().optional(),
    status: entityStatusSchema.optional().default('active'),
  })
  .strict()

export const updateInvestorBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255).optional(),
    phone: phoneSchema
      .refine((v) => v.replace(/\D/g, '').length >= 10, {
        message: 'Phone must have at least 10 digits',
      })
      .optional(),
    email: nullableEmailSchema,
    address: z.string().trim().max(4000).nullable().optional(),
    status: entityStatusSchema.optional(),
  })
  .strict()

export type ListInvestorsQuery = z.infer<typeof listInvestorsQuerySchema>
export type CreateInvestorBody = z.infer<typeof createInvestorBodySchema>
export type UpdateInvestorBody = z.infer<typeof updateInvestorBodySchema>
