import cron from 'node-cron'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'
import { cashDayCloseService } from '../services/cashDayClose.service.js'

let started = false

/**
 * Runs at 23:59:59 Asia/Kolkata every day and closes Manage Cash for that calendar date.
 * closing = opening + day's cash movements; operating income/expense stored for reports.
 * Settings openingCashBalance becomes next day's opening; cashLedgerFromDate advances.
 */
export function startCashDayCloseCron(): void {
  if (!env.CASH_DAY_CLOSE_CRON_ENABLED) {
    logger.info('Cash day-close cron disabled (CASH_DAY_CLOSE_CRON_ENABLED=false)')
    return
  }
  if (started) return
  started = true

  const tz = env.CASH_DAY_CLOSE_TZ
  // second minute hour day month weekday
  const expression = '59 59 23 * * *'

  if (!cron.validate(expression)) {
    logger.error({ expression }, 'Invalid cash day-close cron expression')
    return
  }

  cron.schedule(
    expression,
    () => {
      void (async () => {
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
            },
            'Cash day-close cron completed',
          )
        } catch (err) {
          logger.error({ err }, 'Cash day-close cron failed')
        }
      })()
    },
    { timezone: tz },
  )

  logger.info({ expression, timezone: tz }, 'Cash day-close cron scheduled')
}
