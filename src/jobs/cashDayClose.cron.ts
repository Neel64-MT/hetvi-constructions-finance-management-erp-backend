import cron from 'node-cron'
import { env, hasRedis } from '../config/env.js'
import { logger } from '../config/logger.js'
import { acquireRedisLock } from '../services/common/locks/redisLock.js'
import { cashDayCloseService } from '../services/cashDayClose.service.js'

let started = false

/**
 * Runs at 23:59:59 Asia/Kolkata every day and closes Manage Cash for that calendar date.
 * When Redis is configured, a distributed lock prevents duplicate runs across instances.
 * Without Redis, assume a single process (document in Phase 10 ops notes).
 */
export function startCashDayCloseCron(): void {
  if (!env.CASH_DAY_CLOSE_CRON_ENABLED) {
    logger.info('Cash day-close cron disabled (CASH_DAY_CLOSE_CRON_ENABLED=false)')
    return
  }
  if (started) return
  started = true

  const tz = env.CASH_DAY_CLOSE_TZ
  const expression = '59 59 23 * * *'

  if (!cron.validate(expression)) {
    logger.error({ expression }, 'Invalid cash day-close cron expression')
    return
  }

  cron.schedule(
    expression,
    () => {
      void (async () => {
        const lock = await acquireRedisLock('lock:cash-day-close', 120_000)
        if (!lock.acquired) {
          logger.info('Cash day-close skipped — another instance holds the lock')
          return
        }
        try {
          const result = await cashDayCloseService.closeToday(tz)
          logger.info(
            {
              date: result.date,
              alreadyClosed: result.alreadyClosed,
              openingBalance: result.openingBalance,
              totalIncome: result.totalIncome,
              totalExpense: result.totalExpense,
              closingBalance: result.closingBalance,
              nextOpeningDate: result.nextOpeningDate,
              redisLock: hasRedis(),
            },
            'Cash day-close cron completed',
          )
        } catch (err) {
          logger.error({ err }, 'Cash day-close cron failed')
        } finally {
          await lock.unlock()
        }
      })()
    },
    { timezone: tz },
  )

  logger.info(
    { expression, timezone: tz, redisLock: hasRedis() },
    'Cash day-close cron scheduled',
  )
}
