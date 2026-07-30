import { z } from 'zod'
import { paginationSchema } from './common.validator.js'
import { dateOnlySchema, paymentSourceSchema } from './finance.validator.js'

export const loanTypeSchema = z.enum(['taken', 'given'])
export const loanPartyTypeSchema = z.enum(['bank', 'individual', 'company'])
export const interestTypeSchema = z.enum(['none', 'simple', 'compound'])
export const emiFrequencySchema = z.enum(['none', 'monthly', 'quarterly', 'yearly'])
export const loanStatusSchema = z.enum(['active', 'closed', 'cancelled'])

/** Accept null/undefined/"" and valid UUIDs (frontend often sends ""). */
const optionalUuid = z.preprocess(
  (v) => (v === '' || v === undefined ? null : v),
  z.string().uuid().nullable(),
)

export const listLoansQuerySchema = paginationSchema
  .extend({
    search: z.string().trim().max(200).optional(),
    loanType: loanTypeSchema.optional(),
    partyType: loanPartyTypeSchema.optional(),
    agencyId: z.preprocess(
      (v) => (v === '' || v === undefined ? undefined : v),
      z.string().uuid().optional(),
    ),
    vendorId: z.preprocess(
      (v) => (v === '' || v === undefined ? undefined : v),
      z.string().uuid().optional(),
    ),
    lenderBankId: z.preprocess(
      (v) => (v === '' || v === undefined ? undefined : v),
      z.string().uuid().optional(),
    ),
    status: loanStatusSchema.optional(),
    fromDate: dateOnlySchema.optional(),
    toDate: dateOnlySchema.optional(),
    sortBy: z
      .enum([
        'loanDate',
        'createdAt',
        'principalAmount',
        'outstandingPrincipal',
        'totalOutstanding',
        'status',
        'title',
      ])
      .default('loanDate'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()

function refineCounterpartyAndFunding(
  val: {
    partyType?: 'bank' | 'individual' | 'company'
    lenderBankId?: string | null
    agencyId?: string | null
    vendorId?: string | null
    fundingMode?: 'bank' | 'cash'
    fundingBankId?: string | null
    loanDate?: string
    dueDate?: string | null
    interestType?: 'none' | 'simple' | 'compound'
    interestRate?: number
  },
  ctx: z.RefinementCtx,
) {
  if (val.partyType === 'bank' && !val.lenderBankId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Select a lender bank',
      path: ['lenderBankId'],
    })
  }
  if (val.partyType === 'individual' && !val.vendorId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Select a vendor',
      path: ['vendorId'],
    })
  }
  if (val.partyType === 'company' && !val.agencyId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Select a party (agency)',
      path: ['agencyId'],
    })
  }
  if (val.fundingMode === 'bank' && !val.fundingBankId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Select a funding bank',
      path: ['fundingBankId'],
    })
  }
  if (val.loanDate && val.dueDate && val.dueDate < val.loanDate) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Due date must be on or after loan date',
      path: ['dueDate'],
    })
  }
}

const loanBodyBase = z
  .object({
    loanType: loanTypeSchema,
    partyType: loanPartyTypeSchema,
    lenderBankId: optionalUuid.optional(),
    agencyId: optionalUuid.optional(),
    vendorId: optionalUuid.optional(),
    title: z.string().trim().min(1).max(512),
    principalAmount: z.coerce.number().finite().positive('Principal amount must be greater than 0'),
    interestType: interestTypeSchema.optional().default('none'),
    interestRate: z.coerce.number().finite().min(0).optional().default(0),
    loanDate: dateOnlySchema,
    dueDate: z.preprocess(
      (v) => (v === '' || v === undefined ? null : v),
      dateOnlySchema.nullable(),
    ),
    emiFrequency: emiFrequencySchema.optional().default('none'),
    referenceNumber: z.preprocess(
      (v) => (v === '' || v === undefined ? null : v),
      z.string().trim().max(128).nullable(),
    ),
    notes: z.preprocess(
      (v) => (v === '' || v === undefined ? null : v),
      z.string().trim().max(4000).nullable(),
    ),
    fundingMode: paymentSourceSchema,
    fundingBankId: optionalUuid.optional(),
  })
  .strict()

export const createLoanBodySchema = loanBodyBase.superRefine(refineCounterpartyAndFunding)

export const updateLoanBodySchema = loanBodyBase
  .partial()
  .extend({
    loanType: loanTypeSchema.optional(),
    partyType: loanPartyTypeSchema.optional(),
    title: z.string().trim().min(1).max(512).optional(),
    principalAmount: z.coerce
      .number()
      .finite()
      .positive('Principal amount must be greater than 0')
      .optional(),
    interestType: interestTypeSchema.optional(),
    interestRate: z.coerce.number().finite().min(0).optional(),
    fundingMode: paymentSourceSchema.optional(),
    status: loanStatusSchema.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.partyType === 'bank' && val.lenderBankId === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select a lender bank',
        path: ['lenderBankId'],
      })
    }
    if (val.partyType === 'individual' && val.vendorId === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select a vendor',
        path: ['vendorId'],
      })
    }
    if (val.partyType === 'company' && val.agencyId === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select a party (agency)',
        path: ['agencyId'],
      })
    }
    if (val.fundingMode === 'bank' && val.fundingBankId === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select a funding bank',
        path: ['fundingBankId'],
      })
    }
    if (val.loanDate && val.dueDate && val.dueDate < val.loanDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Due date must be on or after loan date',
        path: ['dueDate'],
      })
    }
  })

export type ListLoansQuery = z.infer<typeof listLoansQuerySchema>
export type CreateLoanBody = z.infer<typeof createLoanBodySchema>
export type UpdateLoanBody = z.infer<typeof updateLoanBodySchema>
