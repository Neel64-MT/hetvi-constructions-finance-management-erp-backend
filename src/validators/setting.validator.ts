import { z } from 'zod'
import { SETTINGS_KEYS } from '../constants/settingsKeys.js'

const companySectionSchema = z
  .object({
    companyName: z.string().trim().min(1).max(255),
    address: z.string().trim().max(2000).optional(),
    gstin: z.string().trim().max(32).optional(),
    openingCashBalance: z.coerce.number().finite().optional(),
    cashLedgerFromDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'cashLedgerFromDate must be YYYY-MM-DD')
      .nullable()
      .optional(),
  })
  .strict()

const applicationSectionSchema = z
  .object({
    appName: z.string().trim().min(1).max(128),
    locale: z.string().trim().min(2).max(16),
  })
  .strict()

const financialYearSectionSchema = z
  .object({
    startMonth: z.coerce.number().int().min(1).max(12),
    endMonth: z.coerce.number().int().min(1).max(12),
    label: z.string().trim().max(64).optional(),
  })
  .strict()

const preferencesSectionSchema = z
  .object({
    dateFormat: z.string().trim().min(1).max(32),
    currency: z.string().trim().min(1).max(8),
    timeZone: z.string().trim().min(1).max(64),
    theme: z.string().trim().max(32).nullable().optional(),
  })
  .strict()

export const settingsKeyParamSchema = z.object({
  key: z.enum([
    SETTINGS_KEYS.COMPANY,
    SETTINGS_KEYS.APPLICATION,
    SETTINGS_KEYS.FINANCIAL_YEAR,
    SETTINGS_KEYS.PREFERENCES,
  ]),
})

export const patchSettingsBodySchema = z
  .object({
    [SETTINGS_KEYS.COMPANY]: companySectionSchema.partial().optional(),
    [SETTINGS_KEYS.APPLICATION]: applicationSectionSchema.partial().optional(),
    [SETTINGS_KEYS.FINANCIAL_YEAR]: financialYearSectionSchema.partial().optional(),
    [SETTINGS_KEYS.PREFERENCES]: preferencesSectionSchema.partial().optional(),
  })
  .strict()

export const patchSettingByKeyBodySchema = z.record(z.unknown())

export const companyValueSchema = companySectionSchema
export const applicationValueSchema = applicationSectionSchema
export const financialYearValueSchema = financialYearSectionSchema
export const preferencesValueSchema = preferencesSectionSchema

export type PatchSettingsBody = z.infer<typeof patchSettingsBodySchema>
