import { z } from 'zod'
import { emailSchema, entityStatusSchema, masterListQuerySchema, optionalPhoneSchema } from './common.validator.js'

const gstNumberSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Enter a valid GST number')

const panNumberSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a valid PAN number')

const optionalEmailSchema = z
  .union([emailSchema, z.literal('')])
  .optional()
  .transform((v) => (v ? v : undefined))

const nullableEmailSchema = z
  .union([emailSchema, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null))

const optionalGstSchema = z
  .union([gstNumberSchema, z.literal('')])
  .optional()
  .transform((v) => (v ? v : undefined))

const nullableGstSchema = z
  .union([gstNumberSchema, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null))

const optionalPanSchema = z
  .union([panNumberSchema, z.literal('')])
  .optional()
  .transform((v) => (v ? v : undefined))

const nullablePanSchema = z
  .union([panNumberSchema, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null))

const optionalMobileSchema = optionalPhoneSchema.refine(
  (v) => !v || v.replace(/\D/g, '').length >= 10,
  { message: 'Mobile must have at least 10 digits' },
)

export const listPartnersQuerySchema = masterListQuerySchema([
  'name',
  'createdAt',
  'status',
  'city',
] as const)

export const createPartnerBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Partner name is required').max(255),
    contactPerson: z.string().trim().max(255).optional(),
    mobile: optionalMobileSchema,
    email: optionalEmailSchema,
    gstNumber: optionalGstSchema,
    panNumber: optionalPanSchema,
    address: z.string().trim().max(4000).optional(),
    city: z.string().trim().max(128).optional(),
    state: z.string().trim().max(128).optional(),
    pincode: z.string().trim().max(16).optional(),
    notes: z.string().trim().max(4000).optional(),
    status: entityStatusSchema.optional(),
  })
  .strict()

export const updatePartnerBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255).optional(),
    contactPerson: z.string().trim().max(255).nullable().optional(),
    mobile: optionalMobileSchema,
    email: nullableEmailSchema,
    gstNumber: nullableGstSchema,
    panNumber: nullablePanSchema,
    address: z.string().trim().max(4000).nullable().optional(),
    city: z.string().trim().max(128).nullable().optional(),
    state: z.string().trim().max(128).nullable().optional(),
    pincode: z.string().trim().max(16).nullable().optional(),
    notes: z.string().trim().max(4000).nullable().optional(),
    status: entityStatusSchema.optional(),
  })
  .strict()

export const partnerStatusBodySchema = z.object({ status: entityStatusSchema }).strict()

export type ListPartnersQuery = z.infer<typeof listPartnersQuerySchema>
export type CreatePartnerBody = z.infer<typeof createPartnerBodySchema>
export type UpdatePartnerBody = z.infer<typeof updatePartnerBodySchema>
