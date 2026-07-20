import { z } from 'zod'
import { buildDatabaseUrl, stripEnvValue, syncDatabaseUrlFromEnv } from './databaseUrl.js'

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined ? undefined : stripEnvValue(v)))

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().min(1).default('FinERP'),
  /** Prefer `PORT`; falls back to `APP_PORT`, then 3000 */
  PORT: z.coerce.number().int().positive().optional(),
  APP_PORT: z.coerce.number().int().positive().optional(),
  API_PREFIX: z.string().startsWith('/').default('/api/v1'),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === '1' || v === 'true'),

  DATABASE_URL: optionalString,
  DB_HOST: optionalString,
  DB_PORT: z.coerce.number().int().positive().optional(),
  DB_USERNAME: optionalString,
  DB_PASSWORD: optionalString,
  DB_DATABASE: optionalString,
  DB_POOL_MIN: z.coerce.number().int().nonnegative().optional(),
  DB_POOL_MAX: z.coerce.number().int().positive().optional(),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES_IN: z.string().min(1).default('15m'),
  JWT_ISSUER: z.string().min(1).default('finerp-api'),
  JWT_AUDIENCE: z.string().min(1).default('finerp-client'),

  REFRESH_COOKIE_NAME: z.string().min(1).default('finerp_refresh'),
  REFRESH_TOKEN_EXPIRES_IN: z.string().min(1).default('7d'),
  REFRESH_TOKEN_REMEMBER_EXPIRES_IN: z.string().min(1).default('30d'),
  REFRESH_TOKEN_BYTES: z.coerce.number().int().min(32).max(128).default(64),

  ARGON2_MEMORY: z.coerce.number().int().positive().optional(),
  ARGON2_TIME: z.coerce.number().int().positive().optional(),
  ARGON2_PARALLELISM: z.coerce.number().int().positive().optional(),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  LOG_PRETTY: z
    .string()
    .optional()
    .transform((v) => v === '1' || v === 'true'),

  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),

  JSON_BODY_LIMIT: z.string().default('1mb'),

  UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(10_485_760),
  UPLOAD_DIR: z.string().default('uploads'),

  EMAIL_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === '1' || v === 'true'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().optional(),

  DATA_ENCRYPTION_KEY: z.string().optional(),

  SEED_ADMIN_EMAIL: z.string().email().optional(),
  SEED_ADMIN_PASSWORD: z.string().min(6).optional(),

  CASH_DAY_CLOSE_CRON_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== '0' && v !== 'false'),
  CASH_DAY_CLOSE_TZ: z.string().min(1).default('Asia/Kolkata'),
})

type RawEnv = z.infer<typeof envSchema>

export type Env = Omit<
  RawEnv,
  'PORT' | 'APP_PORT' | 'DATABASE_URL' | 'DB_HOST' | 'DB_PORT' | 'DB_USERNAME' | 'DB_PASSWORD' | 'DB_DATABASE'
> & {
  APP_PORT: number
  DATABASE_URL: string
  DB_POOL_MIN?: number
  DB_POOL_MAX?: number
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

  if (data.NODE_ENV === 'production' && data.JWT_ACCESS_SECRET.includes('change-me')) {
    console.error('JWT_ACCESS_SECRET must be set to a secure value in production')
    process.exit(1)
  }

  return {
    NODE_ENV: data.NODE_ENV,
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
    LOG_PRETTY: data.LOG_PRETTY,
    CORS_ORIGIN: data.CORS_ORIGIN,
    RATE_LIMIT_WINDOW_MS: data.RATE_LIMIT_WINDOW_MS,
    RATE_LIMIT_MAX: data.RATE_LIMIT_MAX,
    AUTH_RATE_LIMIT_MAX: data.AUTH_RATE_LIMIT_MAX,
    JSON_BODY_LIMIT: data.JSON_BODY_LIMIT,
    UPLOAD_MAX_BYTES: data.UPLOAD_MAX_BYTES,
    UPLOAD_DIR: data.UPLOAD_DIR,
    EMAIL_ENABLED: data.EMAIL_ENABLED,
    SMTP_HOST: data.SMTP_HOST,
    SMTP_PORT: data.SMTP_PORT,
    SMTP_USER: data.SMTP_USER,
    SMTP_PASS: data.SMTP_PASS,
    EMAIL_FROM: data.EMAIL_FROM,
    DATA_ENCRYPTION_KEY: data.DATA_ENCRYPTION_KEY,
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
