import type { Request } from 'express'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { bankRepository } from '../repositories/bank.repository.js'
import { bankEntryRepository } from '../repositories/bankEntry.repository.js'
import { cashEntryRepository } from '../repositories/cashEntry.repository.js'
import { settingRepository } from '../repositories/setting.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { SETTINGS_KEYS, DEFAULT_COMPANY_SETTINGS } from '../constants/settingsKeys.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { decimalToNumber, round2 } from '../shared/finance/money.js'
import { companyValueSchema } from '../validators/setting.validator.js'
import {
  getCompanyCashSettings,
  getCurrentBankBalance,
  getCurrentCashBalance,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from './finance/balance.service.js'

export class OpeningBalanceService {
  async getSummary() {
    const banks = await prisma.bank.findMany({
      where: { deletedAt: null, status: 'active' },
      orderBy: { name: 'asc' },
    })
    const { openingCash, currentCash, cashLedgerFromDate } = await prisma.$transaction(
      async (tx) => {
        const settings = await getCompanyCashSettings(tx)
        return {
          openingCash: settings.openingCashBalance,
          currentCash: await getCurrentCashBalance(tx),
          cashLedgerFromDate: settings.cashLedgerFromDate,
        }
      },
    )
    const bankRows = await Promise.all(
      banks.map(async (b) => {
        const current = await prisma.$transaction(async (tx) => getCurrentBankBalance(tx, b.id))
        return {
          bankId: b.id,
          bankName: b.name,
          openingBalance: decimalToNumber(b.openingBalance),
          currentBalance: round2(current),
        }
      }),
    )
    return {
      openingCashBalance: round2(openingCash),
      currentCashBalance: round2(currentCash),
      cashLedgerFromDate,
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
    return { openingCashBalance: round2(openingCashBalance) }
  }
}

export const openingBalanceService = new OpeningBalanceService()
