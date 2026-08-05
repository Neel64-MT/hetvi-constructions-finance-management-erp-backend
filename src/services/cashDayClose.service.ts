import type { Request } from 'express'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { SETTINGS_KEYS, DEFAULT_COMPANY_SETTINGS } from '../constants/settingsKeys.js'
import { cashDailyBalanceRepository } from '../repositories/cashDailyBalance.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { ConflictError } from '../shared/exceptions/AppError.js'
import {
  decimalToNumber,
  formatDateOnly,
  parseDateOnly,
  round2,
} from '../shared/finance/money.js'
import { companyValueSchema } from '../validators/setting.validator.js'
import { paginatedResult } from '../shared/utils/index.js'
import {
  getCompanyCashSettings,
  lockCashSettings,
  recalculateCashSnapshots,
} from './finance/balance.service.js'

function addCalendarDays(isoDate: string, days: number): string {
  const d = parseDateOnly(isoDate)
  d.setUTCDate(d.getUTCDate() + days)
  return formatDateOnly(d)
}

/** Calendar YYYY-MM-DD in Asia/Kolkata. */
export function todayInTimeZone(timeZone = 'Asia/Kolkata'): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function mapDailyRow(row: {
  id: string
  date: Date
  openingBalance: { toNumber(): number }
  totalIncome: { toNumber(): number }
  totalExpense: { toNumber(): number }
  closingBalance: { toNumber(): number }
  closedAt: Date
  createdAt: Date
}) {
  return {
    id: row.id,
    date: formatDateOnly(row.date),
    openingBalance: decimalToNumber(row.openingBalance),
    totalIncome: decimalToNumber(row.totalIncome),
    totalExpense: decimalToNumber(row.totalExpense),
    closingBalance: decimalToNumber(row.closingBalance),
    closedAt: row.closedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  }
}

export class CashDayCloseService {
  async listHistory(page = 1, limit = 20) {
    const skip = (page - 1) * limit
    const [rows, total] = await cashDailyBalanceRepository.list(skip, limit)
    return paginatedResult(rows.map(mapDailyRow), page, limit, total)
  }

  async getByDate(date: string) {
    const row = await cashDailyBalanceRepository.findByDate(date)
    return row ? mapDailyRow(row) : null
  }

  /**
   * Close Manage Cash for calendar day `businessDate` (YYYY-MM-DD).
   * Formula: closing = opening + operating income − operating expense
   * Then set settings.openingCashBalance = closing and cashLedgerFromDate = next day.
   */
  async closeDay(businessDate: string, req?: Request) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) {
      throw new ConflictError('businessDate must be YYYY-MM-DD')
    }

    const existing = await cashDailyBalanceRepository.findByDate(businessDate)
    if (existing) {
      return {
        alreadyClosed: true,
        ...mapDailyRow(existing),
        nextOpeningDate: addCalendarDays(businessDate, 1),
        nextOpeningBalance: decimalToNumber(existing.closingBalance),
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      await lockCashSettings(tx)

      const again = await cashDailyBalanceRepository.findByDate(businessDate, tx)
      if (again) {
        return {
          alreadyClosed: true as const,
          row: again,
        }
      }

      const settings = await getCompanyCashSettings(tx)
      const prior = await cashDailyBalanceRepository.findLatestBefore(businessDate, tx)

      let opening: number
      if (prior) {
        opening = decimalToNumber(prior.closingBalance)
      } else {
        // Start-of-day opening = current seed/settings + all ledger movements before this date
        opening = settings.openingCashBalance
        const priorWhere = {
          deletedAt: null as null,
          date: {
            ...(settings.cashLedgerFromDate
              ? { gte: parseDateOnly(settings.cashLedgerFromDate) }
              : {}),
            lt: parseDateOnly(businessDate),
          },
        }
        const priorEntries = await tx.cashEntry.findMany({
          where: priorWhere,
          select: { entryType: true, amount: true },
        })
        for (const e of priorEntries) {
          const amt = decimalToNumber(e.amount)
          opening += e.entryType === 'credit' ? amt : -amt
        }
        opening = round2(opening)
      }

      // If ledger already advanced past this day, refuse (would re-count or skip).
      if (settings.cashLedgerFromDate && settings.cashLedgerFromDate > businessDate) {
        throw new ConflictError(
          `Day ${businessDate} is already behind the cash ledger start date ${settings.cashLedgerFromDate}`,
        )
      }

      const dayStart = parseDateOnly(businessDate)
      const entries = await tx.cashEntry.findMany({
        where: {
          deletedAt: null,
          date: dayStart,
        },
        select: { entryType: true, entryClass: true, flowType: true, amount: true },
      })

      let totalIncome = 0
      let totalExpense = 0
      let dayNet = 0
      for (const e of entries) {
        const amt = decimalToNumber(e.amount)
        dayNet += e.entryType === 'credit' ? amt : -amt
        // History KPIs: operating cash income / expense only (Manage Cash operating rows)
        if (e.entryClass === 'operating' && e.flowType === 'income' && e.entryType === 'credit') {
          totalIncome += amt
        } else if (
          e.entryClass === 'operating' &&
          e.flowType === 'expense' &&
          e.entryType === 'debit'
        ) {
          totalExpense += amt
        }
      }
      totalIncome = round2(totalIncome)
      totalExpense = round2(totalExpense)
      // Closing carries full cash (operating + transfers/adjustments) so money is not lost.
      // When the day has only operating rows: closing = opening + income − expense.
      const closingBalance = round2(opening + dayNet)
      const nextDay = addCalendarDays(businessDate, 1)
      const closedAt = new Date()

      const row = await cashDailyBalanceRepository.create(
        {
          date: businessDate,
          openingBalance: opening,
          totalIncome,
          totalExpense,
          closingBalance,
          closedAt,
        },
        tx,
      )

      const companyRow = await tx.appSetting.findUnique({ where: { key: SETTINGS_KEYS.COMPANY } })
      const merged = companyValueSchema.parse({
        ...DEFAULT_COMPANY_SETTINGS,
        ...((companyRow?.value as object) ?? {}),
        openingCashBalance: closingBalance,
        cashLedgerFromDate: nextDay,
      })

      await tx.appSetting.upsert({
        where: { key: SETTINGS_KEYS.COMPANY },
        create: { key: SETTINGS_KEYS.COMPANY, value: merged },
        update: { value: merged },
      })

      await recalculateCashSnapshots(tx)

      return { alreadyClosed: false as const, row, nextDay, closingBalance }
    })

    if (result.alreadyClosed) {
      return {
        alreadyClosed: true,
        ...mapDailyRow(result.row),
        nextOpeningDate: addCalendarDays(businessDate, 1),
        nextOpeningBalance: decimalToNumber(result.row.closingBalance),
      }
    }

    if (req) {
      await logFinanceAudit(req, AuditAction.FINANCE_CASH_DAY_CLOSE, 'cash_daily_balance', result.row.id, {
        date: businessDate,
        openingBalance: decimalToNumber(result.row.openingBalance),
        totalIncome: decimalToNumber(result.row.totalIncome),
        totalExpense: decimalToNumber(result.row.totalExpense),
        closingBalance: result.closingBalance,
        nextOpeningDate: result.nextDay,
      })
    }

    return {
      alreadyClosed: false,
      ...mapDailyRow(result.row),
      nextOpeningDate: result.nextDay,
      nextOpeningBalance: result.closingBalance,
    }
  }

  /** Close "today" in the given timezone (used by 23:59:59 cron). */
  async closeToday(timeZone = 'Asia/Kolkata', req?: Request) {
    return this.closeDay(todayInTimeZone(timeZone), req)
  }
}

export const cashDayCloseService = new CashDayCloseService()
