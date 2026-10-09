import type { Prisma } from '@prisma/client'
import { billSettlementRepository } from '../../repositories/billSettlement.repository.js'
import { ConflictError } from '../../shared/exceptions/AppError.js'
import { formatDateOnly, round2 } from '../../shared/finance/money.js'
import { billStatusFor, computeBill } from './computeBill.js'

/**
 * Soft-delete the Secondary bills linked to deleted bank entries so their
 * Secondary Asset and P&L commission disappear together with the entry.
 * Bills that already have settlements are either blocked (user delete) or left alone (import rollback).
 */
export async function softDeleteSecondaryBillsForEntries(
  tx: Prisma.TransactionClient,
  bankEntryIds: string[],
  opts: { onSettled: 'block' | 'skip' },
): Promise<number> {
  if (!bankEntryIds.length) return 0
  const bills = await tx.bill.findMany({
    where: { secondaryBankEntryId: { in: bankEntryIds }, deletedAt: null },
    select: {
      id: true,
      date: true,
      _count: { select: { settlements: { where: { deletedAt: null } } } },
    },
  })
  let deleted = 0
  const now = new Date()
  for (const bill of bills) {
    if (bill._count.settlements > 0) {
      if (opts.onSettled === 'block') {
        throw new ConflictError(
          `Delete the settlements recorded against the Secondary bill dated ${formatDateOnly(bill.date)} first`,
        )
      }
      continue
    }
    await tx.bill.update({ where: { id: bill.id }, data: { deletedAt: now } })
    deleted += 1
  }
  return deleted
}

/**
 * Keep a Secondary bill in step with its bank entry when the entry's amount or date
 * is edited. Commission percent is kept and re-applied on the new Net Amount.
 */
export async function syncSecondaryBillFromEntry(
  tx: Prisma.TransactionClient,
  bankEntryId: string,
  change: { amount?: number; date?: Date },
): Promise<void> {
  if (change.amount === undefined && change.date === undefined) return
  const bill = await tx.bill.findFirst({
    where: { secondaryBankEntryId: bankEntryId, deletedAt: null },
  })
  if (!bill) return

  const settled = await billSettlementRepository.settledTotal(bill.id, tx)
  const dateChanged =
    change.date !== undefined && change.date.getTime() !== bill.date.getTime()
  if (dateChanged && settled > 0) {
    throw new ConflictError('Bill date cannot be changed when settlements exist')
  }

  const netAmount = change.amount !== undefined ? round2(change.amount) : bill.netAmount.toNumber()
  const math = computeBill({ netAmount, commissionPercent: bill.commissionPercent.toNumber() })
  const remaining = round2(math.initialDueAmount - settled)
  if (remaining < -0.001) {
    throw new ConflictError('Updated due amount is less than settled total', {
      initialDueAmount: math.initialDueAmount,
      settled,
    })
  }

  await tx.bill.update({
    where: { id: bill.id },
    data: {
      ...(dateChanged ? { date: change.date } : {}),
      netAmount,
      totalAmount: math.totalAmount,
      commissionAmount: math.commissionAmount,
      initialDueAmount: math.initialDueAmount,
      remainingAmount: remaining,
      status: billStatusFor(math.initialDueAmount, remaining),
    },
  })
}
