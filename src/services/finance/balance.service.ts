import type { Prisma } from '@prisma/client'
import { env } from '../../config/env.js'
import { SETTINGS_KEYS, DEFAULT_COMPANY_SETTINGS } from '../../constants/settingsKeys.js'
import { ConflictError } from '../../shared/exceptions/AppError.js'
import { decimalToNumber, parseDateOnly, round2, signedAmount } from '../../shared/finance/money.js'

export type BalanceEntryRow = {
  id: string
  entryType: 'credit' | 'debit'
  amount: { toNumber(): number }
}

export type CompanyCashSettings = {
  openingCashBalance: number
  cashLedgerFromDate: string | null
}

export async function lockBankRow(tx: Prisma.TransactionClient, bankId: string): Promise<void> {
  await tx.$executeRaw`SELECT id FROM banks WHERE id = ${bankId}::uuid FOR UPDATE`
}

export async function lockCashSettings(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT key FROM app_settings WHERE key = ${SETTINGS_KEYS.COMPANY} FOR UPDATE`
}

export async function getCompanyCashSettings(tx: Prisma.TransactionClient): Promise<CompanyCashSettings> {
  const row = await tx.appSetting.findUnique({ where: { key: SETTINGS_KEYS.COMPANY } })
  const value = (row?.value ?? DEFAULT_COMPANY_SETTINGS) as {
    openingCashBalance?: number
    cashLedgerFromDate?: string | null
  }
  const ledgerFrom = value.cashLedgerFromDate
  return {
    openingCashBalance: round2(Number(value.openingCashBalance ?? 0)),
    cashLedgerFromDate:
      typeof ledgerFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ledgerFrom) ? ledgerFrom : null,
  }
}

export async function getCashOpeningBalance(tx: Prisma.TransactionClient): Promise<number> {
  const settings = await getCompanyCashSettings(tx)
  return settings.openingCashBalance
}

function cashLedgerWhere(ledgerFromDate: string | null): Prisma.CashEntryWhereInput {
  if (!ledgerFromDate) return { deletedAt: null }
  return {
    deletedAt: null,
    date: { gte: parseDateOnly(ledgerFromDate) },
  }
}

export function computeRunningSnapshots(
  opening: number,
  entries: BalanceEntryRow[],
): Array<{ id: string; previousBalance: number; balanceAfter: number }> {
  let bal = opening
  return entries.map((e) => {
    const previousBalance = round2(bal)
    const amt = decimalToNumber(e.amount)
    bal += signedAmount(e.entryType, amt)
    return { id: e.id, previousBalance, balanceAfter: round2(bal) }
  })
}

export async function recalculateBankSnapshots(
  tx: Prisma.TransactionClient,
  bankId: string,
): Promise<number> {
  const bank = await tx.bank.findFirst({ where: { id: bankId, deletedAt: null } })
  if (!bank) return 0
  const opening = decimalToNumber(bank.openingBalance)
  const entries = await tx.bankEntry.findMany({
    where: { bankId, deletedAt: null },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, entryType: true, amount: true },
  })
  const snapshots = computeRunningSnapshots(opening, entries)
  for (const snap of snapshots) {
    await tx.bankEntry.update({
      where: { id: snap.id },
      data: {
        previousBalance: snap.previousBalance,
        balanceAfter: snap.balanceAfter,
      },
    })
  }
  const last = snapshots[snapshots.length - 1]
  return last ? last.balanceAfter : opening
}

export async function recalculateCashSnapshots(tx: Prisma.TransactionClient): Promise<number> {
  const settings = await getCompanyCashSettings(tx)
  const opening = settings.openingCashBalance
  const entries = await tx.cashEntry.findMany({
    where: cashLedgerWhere(settings.cashLedgerFromDate),
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, entryType: true, amount: true },
  })
  const snapshots = computeRunningSnapshots(opening, entries)
  for (const snap of snapshots) {
    await tx.cashEntry.update({
      where: { id: snap.id },
      data: {
        previousBalance: snap.previousBalance,
        balanceAfter: snap.balanceAfter,
      },
    })
  }
  const last = snapshots[snapshots.length - 1]
  return last ? last.balanceAfter : opening
}

export async function getCurrentBankBalance(
  tx: Prisma.TransactionClient,
  bankId: string,
): Promise<number> {
  const last = await tx.bankEntry.findFirst({
    where: { bankId, deletedAt: null },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    select: { balanceAfter: true },
  })
  if (last) return decimalToNumber(last.balanceAfter)
  const bank = await tx.bank.findFirst({ where: { id: bankId, deletedAt: null } })
  return bank ? decimalToNumber(bank.openingBalance) : 0
}

export async function getCurrentCashBalance(tx: Prisma.TransactionClient): Promise<number> {
  const settings = await getCompanyCashSettings(tx)
  const last = await tx.cashEntry.findFirst({
    where: cashLedgerWhere(settings.cashLedgerFromDate),
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    select: { balanceAfter: true },
  })
  if (last) return decimalToNumber(last.balanceAfter)
  return settings.openingCashBalance
}

export async function assertBankDebitAllowed(
  tx: Prisma.TransactionClient,
  bankId: string,
  debitAmount: number,
): Promise<void> {
  const bank = await tx.bank.findFirst({ where: { id: bankId, deletedAt: null } })
  if (!bank) throw new ConflictError('Bank not found')
  if (!env.ENFORCE_BALANCE_CHECK) return
  const balance = await getCurrentBankBalance(tx, bankId)
  const ccLimit = bank.ccLimit != null ? decimalToNumber(bank.ccLimit) : 0
  const available = round2(balance + ccLimit)
  if (debitAmount > available + 0.0001) {
    throw new ConflictError('Insufficient bank balance', { balance, ccLimit, debitAmount })
  }
}

export async function assertCashDebitAllowed(
  tx: Prisma.TransactionClient,
  debitAmount: number,
): Promise<void> {
  if (!env.ENFORCE_BALANCE_CHECK) return
  const balance = await getCurrentCashBalance(tx)
  if (debitAmount > balance + 0.0001) {
    throw new ConflictError('Insufficient cash balance', { balance, debitAmount })
  }
}

// ── Partner balance helpers ───────────────────────────────────────────────────

export async function lockPartnerRow(tx: Prisma.TransactionClient, partnerId: string): Promise<void> {
  await tx.$executeRaw`SELECT id FROM partners WHERE id = ${partnerId}::uuid FOR UPDATE`
}

/** Lock two bank rows in stable UUID order to prevent deadlocks. */
export async function lockBankRowsInOrder(
  tx: Prisma.TransactionClient,
  bankIdA: string,
  bankIdB: string,
): Promise<void> {
  const [first, second] = bankIdA < bankIdB ? [bankIdA, bankIdB] : [bankIdB, bankIdA]
  await lockBankRow(tx, first)
  if (first !== second) await lockBankRow(tx, second)
}

export async function getCurrentPartnerBalance(
  tx: Prisma.TransactionClient,
  partnerId: string,
): Promise<number> {
  const last = await tx.partnerEntry.findFirst({
    where: { partnerId, deletedAt: null },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    select: { balanceAfter: true },
  })
  if (last) return decimalToNumber(last.balanceAfter)
  const partner = await tx.partner.findFirst({ where: { id: partnerId, deletedAt: null } })
  return partner ? decimalToNumber(partner.openingBalance) : 0
}

export async function recalculatePartnerSnapshots(
  tx: Prisma.TransactionClient,
  partnerId: string,
): Promise<number> {
  const partner = await tx.partner.findFirst({ where: { id: partnerId, deletedAt: null } })
  if (!partner) return 0
  const opening = decimalToNumber(partner.openingBalance)
  const entries = await tx.partnerEntry.findMany({
    where: { partnerId, deletedAt: null },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, entryType: true, amount: true },
  })
  const snapshots = computeRunningSnapshots(opening, entries)
  for (const snap of snapshots) {
    await tx.partnerEntry.update({
      where: { id: snap.id },
      data: { previousBalance: snap.previousBalance, balanceAfter: snap.balanceAfter },
    })
  }
  const last = snapshots[snapshots.length - 1]
  return last ? last.balanceAfter : opening
}

export async function assertPartnerDebitAllowed(
  tx: Prisma.TransactionClient,
  partnerId: string,
  debitAmount: number,
): Promise<void> {
  const balance = await getCurrentPartnerBalance(tx, partnerId)
  if (debitAmount > balance + 0.0001) {
    throw new ConflictError('Insufficient partner balance', { balance, debitAmount })
  }
}
