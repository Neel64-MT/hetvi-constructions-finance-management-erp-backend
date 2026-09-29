import type { Request } from 'express'
import { Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { bankRepository } from '../repositories/bank.repository.js'
import { bankEntryRepository } from '../repositories/bankEntry.repository.js'
import { cashEntryRepository } from '../repositories/cashEntry.repository.js'
import { settingRepository } from '../repositories/setting.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { SETTINGS_KEYS, DEFAULT_COMPANY_SETTINGS } from '../constants/settingsKeys.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { decimalToNumber, parseDateOnly, round2, signedAmount } from '../shared/finance/money.js'
import { companyValueSchema } from '../validators/setting.validator.js'
import {
  getCompanyCashSettings,
  getCurrentCashBalance,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from './finance/balance.service.js'
import { invalidateDashboardCache } from './common/cache/index.js'

type LatestBalanceRow = { bank_id: string; balance_after: Prisma.Decimal }

export class OpeningBalanceService {
  async getSummary() {
    const banks = await prisma.bank.findMany({
      where: { deletedAt: null, status: 'active' },
      orderBy: { name: 'asc' },
    })

    const [cashBundle, latestBalances] = await Promise.all([
      prisma.$transaction(async (tx) => {
        const settings = await getCompanyCashSettings(tx)
        return {
          openingCash: settings.openingCashBalance,
          currentCash: await getCurrentCashBalance(tx),
          cashLedgerFromDate: settings.cashLedgerFromDate,
        }
      }),
      prisma.$queryRaw<LatestBalanceRow[]>`
        SELECT DISTINCT ON (bank_id) bank_id, balance_after
        FROM bank_entries
        WHERE deleted_at IS NULL
        ORDER BY bank_id, date DESC, created_at DESC, id DESC
      `,
    ])

    const balanceByBank = new Map(
      latestBalances.map((r) => [r.bank_id, decimalToNumber(r.balance_after)]),
    )

    const bankRows = banks.map((b) => ({
      bankId: b.id,
      bankName: b.name,
      openingBalance: decimalToNumber(b.openingBalance),
      currentBalance: round2(balanceByBank.get(b.id) ?? decimalToNumber(b.openingBalance)),
    }))

    return {
      openingCashBalance: round2(cashBundle.openingCash),
      currentCashBalance: round2(cashBundle.currentCash),
      cashLedgerFromDate: cashBundle.cashLedgerFromDate,
      banks: bankRows,
    }
  }

  /** Cash and bank balances including movements on or before asOfDate (inclusive). */
  async getSummaryAsOf(asOfDate: string) {
    const asOf = parseDateOnly(asOfDate)
    const banks = await prisma.bank.findMany({
      where: { deletedAt: null, status: 'active' },
      orderBy: { name: 'asc' },
    })

    const settings = await prisma.$transaction(async (tx) => getCompanyCashSettings(tx))
    const cashDateFilter: Prisma.DateTimeFilter = {
      lte: asOf,
      ...(settings.cashLedgerFromDate ? { gte: parseDateOnly(settings.cashLedgerFromDate) } : {}),
    }

    const [cashGroups, bankGroups] = await Promise.all([
      prisma.cashEntry.groupBy({
        by: ['entryType'],
        where: { deletedAt: null, date: cashDateFilter },
        _sum: { amount: true },
      }),
      prisma.bankEntry.groupBy({
        by: ['bankId', 'entryType'],
        where: { deletedAt: null, date: { lte: asOf } },
        _sum: { amount: true },
      }),
    ])

    let cash = settings.openingCashBalance
    for (const row of cashGroups) {
      const amount = row._sum.amount ? decimalToNumber(row._sum.amount) : 0
      cash += signedAmount(row.entryType, amount)
    }

    const movementByBank = new Map<string, number>()
    for (const row of bankGroups) {
      const amount = row._sum.amount ? decimalToNumber(row._sum.amount) : 0
      const signed = signedAmount(row.entryType, amount)
      movementByBank.set(row.bankId, round2((movementByBank.get(row.bankId) ?? 0) + signed))
    }

    const bankRows = banks.map((b) => {
      const opening = decimalToNumber(b.openingBalance)
      return {
        bankId: b.id,
        bankName: b.name,
        openingBalance: opening,
        currentBalance: round2(opening + (movementByBank.get(b.id) ?? 0)),
      }
    })

    return {
      openingCashBalance: round2(settings.openingCashBalance),
      currentCashBalance: round2(cash),
      cashLedgerFromDate: settings.cashLedgerFromDate,
      banks: bankRows,
    }
  }

  async patchBankOpeningBalance(bankId: string, openingBalance: number, req: Request) {
    const bank = await bankRepository.findById(bankId)
    if (!bank) throw new NotFoundError('Bank not found')
    const hasEntries = await bankEntryRepository.hasAnyForBank(bankId)
    if (hasEntries) {
      throw new ConflictError(
        'Opening balance cannot be changed after transactions exist; use adjustment entries',
      )
    }
    const before = decimalToNumber(bank.openingBalance)
    await prisma.$transaction(async (tx) => {
      await lockBankRow(tx, bankId)
      await tx.bank.update({
        where: { id: bankId },
        data: { openingBalance: round2(openingBalance) },
      })
      await recalculateBankSnapshots(tx, bankId)
    })
    await logFinanceAudit(req, AuditAction.FINANCE_OPENING_BALANCE, 'opening_balance', bankId, {
      register: 'bank',
      before,
      after: round2(openingBalance),
    })
    void invalidateDashboardCache()
    return { bankId, openingBalance: round2(openingBalance) }
  }

  async patchCashOpeningBalance(openingCashBalance: number, req: Request) {
    const hasEntries = await cashEntryRepository.hasAny()
    if (hasEntries) {
      throw new ConflictError(
        'Opening cash balance cannot be changed after transactions exist; use adjustment entries',
      )
    }
    const currentRow = await settingRepository.findByKey(SETTINGS_KEYS.COMPANY)
    const merged = companyValueSchema.parse({
      ...DEFAULT_COMPANY_SETTINGS,
      ...((currentRow?.value as object) ?? {}),
    })
    const before = merged.openingCashBalance
    await prisma.$transaction(async (tx) => {
      await lockCashSettings(tx)
      const next = companyValueSchema.parse({
        ...merged,
        openingCashBalance: round2(openingCashBalance),
      })
      await tx.appSetting.upsert({
        where: { key: SETTINGS_KEYS.COMPANY },
        create: { key: SETTINGS_KEYS.COMPANY, value: next },
        update: { value: next },
      })
      await recalculateCashSnapshots(tx)
    })
    await logFinanceAudit(req, AuditAction.FINANCE_OPENING_BALANCE, 'opening_balance', undefined, {
      register: 'cash',
      before,
      after: round2(openingCashBalance),
    })
    void invalidateDashboardCache()
    return { openingCashBalance: round2(openingCashBalance) }
  }
}

export const openingBalanceService = new OpeningBalanceService()
