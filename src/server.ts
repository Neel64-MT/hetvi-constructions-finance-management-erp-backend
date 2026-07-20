import 'dotenv/config'
import { createApp } from './app.js'
import { env } from './config/env.js'
import { logger } from './config/logger.js'
import { connectDatabase, disconnectDatabase } from './config/database.js'
import { startCashDayCloseCron } from './jobs/cashDayClose.cron.js'

async function bootstrap(): Promise<void> {
  await connectDatabase()
  const app = createApp()

  const server = app.listen(env.APP_PORT, () => {
    logger.info({ port: env.APP_PORT, prefix: env.API_PREFIX }, `${env.APP_NAME} server started`)
    startCashDayCloseCron()
  })

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down')
    server.close(async () => {
      await disconnectDatabase()
      process.exit(0)
    })
  }

  process.on('SIGINT', () => void shutdown('SIGINT'))
  process.on('SIGTERM', () => void shutdown('SIGTERM'))
}

bootstrap().catch((err) => {
  logger.error({ err }, 'Failed to start server')
  process.exit(1)
})
