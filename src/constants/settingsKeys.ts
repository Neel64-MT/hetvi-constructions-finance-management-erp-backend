export const SETTINGS_KEYS = {
  COMPANY: 'company',
  APPLICATION: 'application',
  FINANCIAL_YEAR: 'financialYear',
  PREFERENCES: 'preferences',
} as const

export type SettingsKey = (typeof SETTINGS_KEYS)[keyof typeof SETTINGS_KEYS]

export const ALL_SETTINGS_KEYS: SettingsKey[] = [
  SETTINGS_KEYS.COMPANY,
  SETTINGS_KEYS.APPLICATION,
  SETTINGS_KEYS.FINANCIAL_YEAR,
  SETTINGS_KEYS.PREFERENCES,
]

export const DEFAULT_COMPANY_SETTINGS = {
  companyName: 'FinERP',
  address: '',
  gstin: '',
  openingCashBalance: 0,
  /**
   * YYYY-MM-DD: live cash balance uses openingCashBalance + entries on/after this date.
   * Set by day-end close to next calendar day so closed days are not double-counted.
   * Null = include all cash entries (pre-first-close / seed mode).
   */
  cashLedgerFromDate: null as string | null,
} as const

export const DEFAULT_APPLICATION_SETTINGS = {
  appName: 'FinERP',
  locale: 'en-IN',
} as const

export const DEFAULT_FINANCIAL_YEAR_SETTINGS = {
  startMonth: 4,
  endMonth: 3,
  label: '',
} as const

export const DEFAULT_PREFERENCES_SETTINGS = {
  dateFormat: 'DD/MM/YYYY',
  currency: 'INR',
  timeZone: 'Asia/Kolkata',
  theme: null as string | null,
} as const

export const DEFAULT_SETTINGS: Record<SettingsKey, Record<string, unknown>> = {
  [SETTINGS_KEYS.COMPANY]: { ...DEFAULT_COMPANY_SETTINGS },
  [SETTINGS_KEYS.APPLICATION]: { ...DEFAULT_APPLICATION_SETTINGS },
  [SETTINGS_KEYS.FINANCIAL_YEAR]: { ...DEFAULT_FINANCIAL_YEAR_SETTINGS },
  [SETTINGS_KEYS.PREFERENCES]: { ...DEFAULT_PREFERENCES_SETTINGS },
}
