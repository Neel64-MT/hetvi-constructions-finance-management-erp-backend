/** Strip surrounding quotes from .env values (e.g. `"localhost"`). */
export function stripEnvValue(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const trimmed = value.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

export interface DatabaseUrlParts {
  host: string
  port: number
  username: string
  password: string
  database: string
  poolMax?: number
  schema?: string
}

export function buildDatabaseUrl(parts: DatabaseUrlParts): string {
  const schema = parts.schema ?? 'public'
  const port = parts.port
  const user = encodeURIComponent(parts.username)
  const password = encodeURIComponent(parts.password)
  const params = new URLSearchParams({ schema })
  if (parts.poolMax !== undefined && parts.poolMax > 0) {
    params.set('connection_limit', String(parts.poolMax))
  }
  return `postgresql://${user}:${password}@${parts.host}:${port}/${parts.database}?${params.toString()}`
}

/** Build URL from `process.env` (used by Prisma CLI before full app boot). */
export function buildDatabaseUrlFromProcessEnv(): string | undefined {
  const host = stripEnvValue(process.env.DB_HOST)
  const username = stripEnvValue(process.env.DB_USERNAME)
  const password = stripEnvValue(process.env.DB_PASSWORD)
  const database = stripEnvValue(process.env.DB_DATABASE)
  const port = process.env.DB_PORT ? Number(process.env.DB_PORT) : 5432
  const poolMax = process.env.DB_POOL_MAX ? Number(process.env.DB_POOL_MAX) : undefined

  if (!host || !username || password === undefined || !database) {
    return undefined
  }

  return buildDatabaseUrl({
    host,
    port: Number.isFinite(port) ? port : 5432,
    username,
    password,
    database,
    poolMax: poolMax && Number.isFinite(poolMax) ? poolMax : undefined,
  })
}

/** True when discrete DB_* variables are fully configured. */
export function hasDatabasePartsInEnv(): boolean {
  const host = stripEnvValue(process.env.DB_HOST)
  const username = stripEnvValue(process.env.DB_USERNAME)
  const password = stripEnvValue(process.env.DB_PASSWORD)
  const database = stripEnvValue(process.env.DB_DATABASE)
  return Boolean(host && username && password !== undefined && database)
}

/** Ensures `process.env.DATABASE_URL` is set for Prisma CLI and runtime. */
export function syncDatabaseUrlFromEnv(): void {
  if (hasDatabasePartsInEnv()) {
    const built = buildDatabaseUrlFromProcessEnv()
    if (built) {
      process.env.DATABASE_URL = built
    }
    return
  }
  const existing = stripEnvValue(process.env.DATABASE_URL)
  if (existing) {
    process.env.DATABASE_URL = existing
  }
}
