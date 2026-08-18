import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import 'dotenv/config'
import { syncDatabaseUrlFromEnv } from '../src/config/databaseUrl.js'

const require = createRequire(import.meta.url)
const prismaCli = require.resolve('prisma/build/index.js')

syncDatabaseUrlFromEnv()

if (!process.env.DATABASE_URL) {
  console.error(
    'DATABASE_URL is not set. Provide DATABASE_URL or DB_HOST, DB_USERNAME, DB_PASSWORD, DB_DATABASE in .env',
  )
  process.exit(1)
}

const args = process.argv.slice(2)
if (args.length === 0) {
  console.error('Usage: tsx prisma/run-prisma.ts <prisma-cli-args...>')
  process.exit(1)
}

const result = spawnSync(process.execPath, [prismaCli, ...args], {
  stdio: 'inherit',
  env: process.env,
})

if (result.error) {
  console.error(result.error)
}
process.exit(result.status ?? 1)
