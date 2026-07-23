import { PrismaClient } from '@prisma/client'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

const logLevels: Array<'query' | 'warn' | 'error'> = env.LOG_SQL
  ? ['query', 'warn', 'error']
  : env.NODE_ENV === 'development'
    ? ['warn', 'error']
    : ['error']

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: logLevels,
  })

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
  logger.info('Database disconnected')
}
