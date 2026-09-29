/**
 * Loads .env and builds DATABASE_URL from DB_* before Prisma CLI runs.
 * Usage: tsx prisma/load-env.ts && prisma migrate dev
 */
import 'dotenv/config'
import { syncDatabaseUrlFromEnv } from '../src/config/databaseUrl.js'

syncDatabaseUrlFromEnv()

if (!process.env.DATABASE_URL) {
  console.error(
    'DATABASE_URL is not set. Provide DATABASE_URL or DB_HOST, DB_USERNAME, DB_PASSWORD, DB_DATABASE in .env',
  )
  process.exit(1)
}
