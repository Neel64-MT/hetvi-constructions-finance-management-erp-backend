import { z } from 'zod'
import { buildDatabaseUrl, stripEnvValue, syncDatabaseUrlFromEnv } from './databaseUrl.js'

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined ? undefined : stripEnvValue(v)))

const boolFromEnv = (defaultTrue = false) =>
  z
    .string()
    .optional()
    .transform((v) => {
      if (v === undefined) return defaultTrue
      return v === '1' || v === 'true'
    })

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  /** Deployment tier — separate from NODE_ENV (e.g. NODE_ENV=production + APP_ENV=staging). */
  APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  APP_NAME: z.string().min(1).default('FinERP'),
  /** Prefer `PORT`; falls back to `APP_PORT`, then 3000 */
  PORT: z.coerce.number().int().positive().optional(),
  APP_PORT: z.coerce.number().int().positive().optional(),
  API_PREFIX: z.string().startsWith('/').default('/api/v1'),
  TRUST_PROXY: boolFromEnv(false),

  DATABASE_URL: optionalString,
  DB_HOST: optionalString,
  DB_PORT: z.coerce.number().int().positive().optional(),
  DB_USERNAME: optionalString,
  DB_PASSWORD: optionalString,
  DB_DATABASE: optionalString,
  /**
   * Reserved for external poolers (PgBouncer). Prisma Client only honors
   * `connection_limit` from DB_POOL_MAX — DB_POOL_MIN is documented but unused.
   */
  DB_POOL_MIN: z.coerce.number().int().nonnegative().optional(),
  DB_POOL_MAX: z.coerce.number().int().positive().optional(),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES_IN: z.string().min(1).default('15m'),
  JWT_ISSUER: z.string().min(1).default('finerp-api'),
  JWT_AUDIENCE: z.string().min(1).default('finerp-client'),

  REFRESH_COOKIE_NAME: z.string().min(1).default('finerp_refresh'),
  REFRESH_TOKEN_EXPIRES_IN: z.string().min(1).default('1d'),
  REFRESH_TOKEN_REMEMBER_EXPIRES_IN: z.string().min(1).default('30d'),
  REFRESH_TOKEN_BYTES: z.coerce.number().int().min(32).max(128).default(64),

  ARGON2_MEMORY: z.coerce.number().int().positive().optional(),
  ARGON2_TIME: z.coerce.number().int().positive().optional(),
  ARGON2_PARALLELISM: z.coerce.number().int().positive().optional(),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  LOG_PRETTY: boolFromEnv(false),
  LOG_SQL: boolFromEnv(false),

  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  /** Public frontend URL (password-reset links / docs). Not used for CORS. */
  FRONTEND_URL: optionalString,

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  AUTH_LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  AUTH_RESET_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  UPLOAD_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  EXPORT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  IMPORT_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  /** Per-user budget for Excel Sheet autosave/polling (exempt from the global limiter). */
  SPREADSHEET_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(1_500),

  LOGIN_MAX_FAILURES: z.coerce.number().int().positive().default(5),
  LOGIN_LOCKOUT_MS: z.coerce.number().int().positive().default(900_000),
  LOGIN_FAILURE_WINDOW_MS: z.coerce.number().int().positive().default(900_000),

  /** Public signup — defaults: true in development, false in staging/production when unset. */
  AUTH_SIGNUP_ENABLED: z.string().optional(),
  ALLOW_DEV_RESET_TOKEN: boolFromEnv(false),

  JSON_BODY_LIMIT: z.string().default('1mb'),

  UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(10_485_760),
  UPLOAD_DIR: z.string().default('uploads'),
  IMPORT_MAX_ROWS: z.coerce.number().int().positive().default(5_000),
  /** Shared row cap for bank-entries and cash-entries Sheet1 imports. */
  IMPORT_ENTRY_MAX_ROWS: z.coerce.number().int().positive().default(200),
  /** @deprecated Use IMPORT_ENTRY_MAX_ROWS */
  IMPORT_BANK_ENTRY_MAX_ROWS: z.coerce.number().int().positive().optional(),
  IMPORT_BATCH_SIZE: z.coerce.number().int().positive().default(50),
  /** When false, bank/cash debits may exceed the available balance (balances can go negative). */
  ENFORCE_BALANCE_CHECK: boolFromEnv(true),
  VIRUS_SCAN_ENABLED: boolFromEnv(false),

  EMAIL_ENABLED: boolFromEnv(false),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().optional(),

  DATA_ENCRYPTION_KEY: z.string().optional(),

  /** Optional Redis — enables Redis cache, rate-limit store, and BullMQ. */
  REDIS_URL: optionalString,
  CACHE_TTL_DEFAULT_MS: z.coerce.number().int().positive().default(60_000),
  QUEUE_CONCURRENCY: z.coerce.number().int().positive().default(4),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  METRICS_ENABLED: boolFromEnv(true),

  SEED_ADMIN_EMAIL: z.string().email().optional(),
  SEED_ADMIN_PASSWORD: z.string().min(8).optional(),

  CASH_DAY_CLOSE_CRON_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== '0' && v !== 'false'),
  CASH_DAY_CLOSE_TZ: z.string().min(1).default('Asia/Kolkata'),
})

type RawEnv = z.infer<typeof envSchema>

export type Env = Omit<
  RawEnv,
  | 'PORT'
  | 'APP_PORT'
  | 'DATABASE_URL'
  | 'DB_HOST'
  | 'DB_PORT'
  | 'DB_USERNAME'
  | 'DB_PASSWORD'
  | 'DB_DATABASE'
  | 'AUTH_SIGNUP_ENABLED'
> & {
  APP_PORT: number
  DATABASE_URL: string
  DB_POOL_MIN?: number
  DB_POOL_MAX?: number
  REDIS_URL?: string
  AUTH_SIGNUP_ENABLED: boolean
}

function resolveDatabaseUrl(data: RawEnv): string {
  const hasParts =
    data.DB_HOST &&
    data.DB_USERNAME &&
    data.DB_PASSWORD !== undefined &&
    data.DB_DATABASE

  if (hasParts) {
    return buildDatabaseUrl({
      host: data.DB_HOST!,
      port: data.DB_PORT ?? 5432,
      username: data.DB_USERNAME!,
      password: data.DB_PASSWORD!,
      database: data.DB_DATABASE!,
      poolMax: data.DB_POOL_MAX,
    })
  }

  if (data.DATABASE_URL) {
    return data.DATABASE_URL
  }

  console.error(
    'Database config missing: set DB_HOST, DB_USERNAME, DB_PASSWORD, DB_DATABASE or DATABASE_URL',
  )
  process.exit(1)
}

function isSecureTier(appEnv: Env['APP_ENV'], nodeEnv: Env['NODE_ENV']): boolean {
  return appEnv === 'staging' || appEnv === 'production' || nodeEnv === 'production'
}

function parseEnv(): Env {
  syncDatabaseUrlFromEnv()

  const result = envSchema.safeParse(process.env)
  if (!result.success) {
    const formatted = result.error.flatten().fieldErrors
    console.error('Invalid environment configuration:', formatted)
    process.exit(1)
  }

  const data = result.data
  const DATABASE_URL = resolveDatabaseUrl(data)
  process.env.DATABASE_URL = DATABASE_URL

  const APP_PORT = data.APP_PORT ?? data.PORT ?? 3000
  const secureTier = isSecureTier(data.APP_ENV, data.NODE_ENV)

  if (secureTier && data.JWT_ACCESS_SECRET.includes('change-me')) {
    console.error('JWT_ACCESS_SECRET must be set to a secure value in staging/production')
    process.exit(1)
  }

  if (secureTier && (data.CORS_ORIGIN.trim() === '*' || data.CORS_ORIGIN.includes('*'))) {
    console.error('CORS_ORIGIN must not use wildcards in staging/production')
    process.exit(1)
  }

  const signupRaw = data.AUTH_SIGNUP_ENABLED
  const AUTH_SIGNUP_ENABLED =
    signupRaw === undefined
      ? !secureTier
      : signupRaw === '1' || signupRaw === 'true'

  return {
    NODE_ENV: data.NODE_ENV,
    APP_ENV: data.APP_ENV,
    APP_NAME: data.APP_NAME,
    API_PREFIX: data.API_PREFIX,
    TRUST_PROXY: data.TRUST_PROXY,
    DB_POOL_MIN: data.DB_POOL_MIN,
    DB_POOL_MAX: data.DB_POOL_MAX,
    JWT_ACCESS_SECRET: data.JWT_ACCESS_SECRET,
    JWT_ACCESS_EXPIRES_IN: data.JWT_ACCESS_EXPIRES_IN,
    JWT_ISSUER: data.JWT_ISSUER,
    JWT_AUDIENCE: data.JWT_AUDIENCE,
    REFRESH_COOKIE_NAME: data.REFRESH_COOKIE_NAME,
    REFRESH_TOKEN_EXPIRES_IN: data.REFRESH_TOKEN_EXPIRES_IN,
    REFRESH_TOKEN_REMEMBER_EXPIRES_IN: data.REFRESH_TOKEN_REMEMBER_EXPIRES_IN,
    REFRESH_TOKEN_BYTES: data.REFRESH_TOKEN_BYTES,
    ARGON2_MEMORY: data.ARGON2_MEMORY,
    ARGON2_TIME: data.ARGON2_TIME,
    ARGON2_PARALLELISM: data.ARGON2_PARALLELISM,
    LOG_LEVEL: data.LOG_LEVEL,
    LOG_PRETTY: secureTier ? false : data.LOG_PRETTY,
    LOG_SQL: data.LOG_SQL,
    CORS_ORIGIN: data.CORS_ORIGIN,
    FRONTEND_URL: data.FRONTEND_URL,
    RATE_LIMIT_WINDOW_MS: data.RATE_LIMIT_WINDOW_MS,
    RATE_LIMIT_MAX: data.RATE_LIMIT_MAX,
    AUTH_RATE_LIMIT_MAX: data.AUTH_RATE_LIMIT_MAX,
    AUTH_LOGIN_RATE_LIMIT_MAX: data.AUTH_LOGIN_RATE_LIMIT_MAX,
    AUTH_RESET_RATE_LIMIT_MAX: data.AUTH_RESET_RATE_LIMIT_MAX,
    UPLOAD_RATE_LIMIT_MAX: data.UPLOAD_RATE_LIMIT_MAX,
    EXPORT_RATE_LIMIT_MAX: data.EXPORT_RATE_LIMIT_MAX,
    IMPORT_RATE_LIMIT_MAX: data.IMPORT_RATE_LIMIT_MAX,
    SPREADSHEET_RATE_LIMIT_MAX: data.SPREADSHEET_RATE_LIMIT_MAX,
    LOGIN_MAX_FAILURES: data.LOGIN_MAX_FAILURES,
    LOGIN_LOCKOUT_MS: data.LOGIN_LOCKOUT_MS,
    LOGIN_FAILURE_WINDOW_MS: data.LOGIN_FAILURE_WINDOW_MS,
    AUTH_SIGNUP_ENABLED,
    ALLOW_DEV_RESET_TOKEN: data.ALLOW_DEV_RESET_TOKEN,
    JSON_BODY_LIMIT: data.JSON_BODY_LIMIT,
    UPLOAD_MAX_BYTES: data.UPLOAD_MAX_BYTES,
    UPLOAD_DIR: data.UPLOAD_DIR,
    IMPORT_MAX_ROWS: data.IMPORT_MAX_ROWS,
    IMPORT_ENTRY_MAX_ROWS:
      data.IMPORT_ENTRY_MAX_ROWS ?? data.IMPORT_BANK_ENTRY_MAX_ROWS ?? 500,
    IMPORT_BATCH_SIZE: data.IMPORT_BATCH_SIZE,
    ENFORCE_BALANCE_CHECK: data.ENFORCE_BALANCE_CHECK,
    VIRUS_SCAN_ENABLED: data.VIRUS_SCAN_ENABLED,
    EMAIL_ENABLED: data.EMAIL_ENABLED,
    SMTP_HOST: data.SMTP_HOST,
    SMTP_PORT: data.SMTP_PORT,
    SMTP_USER: data.SMTP_USER,
    SMTP_PASS: data.SMTP_PASS,
    EMAIL_FROM: data.EMAIL_FROM,
    DATA_ENCRYPTION_KEY: data.DATA_ENCRYPTION_KEY,
    REDIS_URL: data.REDIS_URL,
    CACHE_TTL_DEFAULT_MS: data.CACHE_TTL_DEFAULT_MS,
    QUEUE_CONCURRENCY: data.QUEUE_CONCURRENCY,
    SHUTDOWN_TIMEOUT_MS: data.SHUTDOWN_TIMEOUT_MS,
    METRICS_ENABLED: data.METRICS_ENABLED ?? true,
    SEED_ADMIN_EMAIL: data.SEED_ADMIN_EMAIL,
    SEED_ADMIN_PASSWORD: data.SEED_ADMIN_PASSWORD,
    CASH_DAY_CLOSE_CRON_ENABLED: data.CASH_DAY_CLOSE_CRON_ENABLED ?? true,
    CASH_DAY_CLOSE_TZ: data.CASH_DAY_CLOSE_TZ,
    APP_PORT,
    DATABASE_URL,
  }
}

export const env = parseEnv()

export function getCorsOrigins(): string[] {
  return env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
}

export function isSecureAppEnv(): boolean {
  return isSecureTier(env.APP_ENV, env.NODE_ENV)
}

export function hasRedis(): boolean {
  return Boolean(env.REDIS_URL?.trim())
}
