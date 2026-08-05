import 'dotenv/config'
import { createApp } from './app.js'
import { env } from './config/env.js'
import { logger } from './config/logger.js'
import { connectDatabase, disconnectDatabase } from './config/database.js'
import { disconnectRedis } from './config/redis.js'
import { initCache } from './services/common/cache/index.js'
import { getJobQueue, initJobQueue } from './services/common/queue/index.js'
import { attachRedisRateLimitStores } from './middleware/rateLimit.middleware.js'
import { startCashDayCloseCron } from './jobs/cashDayClose.cron.js'
import { ensureBankEntryImportWorker } from './services/bankEntryImport/worker.js'
import { ensureCashEntryImportWorker } from './services/cashEntryImport/worker.js'
import { ensureNotificationWorker } from './services/common/notification/notification.service.js'

async function bootstrap(): Promise<void> {
  await connectDatabase()
  await initCache()
  await initJobQueue()
  // Register workers only after the live queue is chosen (in-process or Redis).
  ensureBankEntryImportWorker()
  ensureCashEntryImportWorker()
  ensureNotificationWorker()
  attachRedisRateLimitStores()

  const app = createApp()

  const server = app.listen(env.APP_PORT, () => {
    logger.info(
      {
        port: env.APP_PORT,
        prefix: env.API_PREFIX,
        appEnv: env.APP_ENV,
        nodeEnv: env.NODE_ENV,
      },
      `${env.APP_NAME} server started`,
    )
    startCashDayCloseCron()
  })

  let shuttingDown = false
  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    logger.info({ signal }, 'Shutting down')

    const forceTimer = setTimeout(() => {
      logger.error('Shutdown timed out — forcing exit')
      process.exit(1)
    }, env.SHUTDOWN_TIMEOUT_MS)
    forceTimer.unref()

    server.close(async () => {
      try {
        await getJobQueue().close()
        await disconnectDatabase()
        await disconnectRedis()
        clearTimeout(forceTimer)
        process.exit(0)
      } catch (err) {
        logger.error({ err }, 'Error during shutdown')
        process.exit(1)
      }
    })
  }

  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Failed to start server')
  process.exit(1)
})
