import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { Pool } from 'pg'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient
  pgPool?: Pool
}

const logLevels: Array<'query' | 'warn' | 'error'> = env.LOG_SQL
  ? ['query', 'warn', 'error']
  : env.NODE_ENV === 'development'
    ? ['warn', 'error']
    : ['error']

function createPgPool(): Pool {
  return new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
  })
}

function createPrismaClient(): PrismaClient {
  const pool = globalForPrisma.pgPool ?? createPgPool()
  if (env.NODE_ENV !== 'production') {
    globalForPrisma.pgPool = pool
  }
  const adapter = new PrismaPg(pool)
  return new PrismaClient({
    adapter,
    log: logLevels,
  })
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}

export async function connectDatabase(): Promise<void> {
  const maxAttempts = 3
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await prisma.$connect()
      logger.info('Database connected')
      return
    } catch (err) {
      logger.warn({ err, attempt }, 'Database connection attempt failed')
      if (attempt === maxAttempts) throw err
      await new Promise((r) => setTimeout(r, 1000 * attempt))
    }
  }
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect()
  if (globalForPrisma.pgPool) {
    await globalForPrisma.pgPool.end()
    globalForPrisma.pgPool = undefined
  }
  logger.info('Database disconnected')
}
