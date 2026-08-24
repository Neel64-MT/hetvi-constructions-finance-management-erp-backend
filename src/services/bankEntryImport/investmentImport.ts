import type { Prisma } from '@prisma/client'
import { prisma } from '../../database/prisma.client.js'
import { decimalToNumber, parseDateOnly, round2 } from '../../shared/finance/money.js'
import { ValidationAppError } from '../../shared/exceptions/AppError.js'
import { cashEntryRepository } from '../../repositories/cashEntry.repository.js'
import { investmentRepository } from '../../repositories/investment.repository.js'
import { investmentTransactionRepository } from '../../repositories/investmentTransaction.repository.js'
import {
  assertCashDebitAllowed,
  lockCashSettings,
  recalculateCashSnapshots,
} from '../finance/balance.service.js'
import { investmentService } from '../investment.service.js'
import type { ValidatedInvestmentImportRow } from './types.js'

function cashLabel(row: ValidatedInvestmentImportRow, investorName: string): string {
  if (row.isUpad) return `UPAD — ${investorName}`
  if (row.operation === 'expense') return `Investment return — ${investorName}`
  return `Investment — ${investorName}`
}

async function findOpenInvestment(
  investorId: string,
  tx: Prisma.TransactionClient,
) {
  return tx.investment.findFirst({
    where: { investorId, deletedAt: null },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  })
}

async function findImportedCashDuplicate(
  opts: {
    date: string
    title: string
    amount: number
    entryType: 'credit' | 'debit'
  },
  tx: Prisma.TransactionClient,
) {
  return tx.cashEntry.findFirst({
    where: {
      deletedAt: null,
      source: 'investment',
      date: parseDateOnly(opts.date),
      title: { equals: opts.title, mode: 'insensitive' },
      amount: opts.amount,
      entryType: opts.entryType,
    },
    select: { id: true, investmentId: true },
  })
}

export type InvestmentImportPersistResult = {
  cashEntryId: string
  investmentId: string
  skipped: boolean
}

/**
 * Persist one Investment/UPAD Excel row as Investment + Cash inside a single transaction.
 * Does not create a BankEntry.
 */
export async function processInvestmentImportRow(
  row: ValidatedInvestmentImportRow,
  createdById: string | null,
): Promise<InvestmentImportPersistResult> {
  if (!row.investorId) {
    throw new ValidationAppError('Investor is not mapped', { investorId: 'Required' })
  }

  const investorId = row.investorId
  const amount = round2(row.amount)

  return prisma.$transaction(async (tx) => {
    await lockCashSettings(tx)

    const investor = await tx.investor.findFirst({
      where: { id: investorId, deletedAt: null },
      select: { id: true, name: true, status: true },
    })
    if (!investor) {
      throw new ValidationAppError('Investor not found', { investorId: 'Not found' })
    }
    if (investor.status !== 'active') {
      throw new ValidationAppError('Investor must be active', { investorId: 'Inactive' })
    }

    const label = cashLabel(row, investor.name)
    const isPayout = row.operation === 'expense' || row.isUpad
    const entryType = isPayout ? 'debit' : 'credit'

    let investment = await findOpenInvestment(investorId, tx)

    const dup = await findImportedCashDuplicate(
      { date: row.date, title: label, amount, entryType },
      tx,
    )
    if (dup) {
      return {
        cashEntryId: dup.id,
        investmentId: dup.investmentId ?? investment?.id ?? '',
        skipped: true,
      }
    }

    if (!isPayout) {
      if (!investment) {
        investment = await investmentRepository.create(
          {
            investor: { connect: { id: investorId } },
            investmentAmount: amount,
            tentativeDealPercent: 0,
            givenAmount: 0,
            pendingAmount: amount,
            profitAmount: 0,
            profitPercent: 0,
            status: 'active',
            fundingMode: 'cash',
            notes: row.notes ?? null,
            date: parseDateOnly(row.date),
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
      } else {
        const nextAmount = round2(decimalToNumber(investment.investmentAmount) + amount)
        await investmentRepository.update(
          investment.id,
          { investmentAmount: nextAmount },
          tx,
        )
        await investmentService.recomputeFold(investment.id, tx)
      }

      const cash = await cashEntryRepository.create(
        {
          date: parseDateOnly(row.date),
          title: label,
          entryType: 'credit',
          amount,
          entryClass: 'operating',
          flowType: 'income',
          notes: row.notes ?? null,
          reference: row.reference?.slice(0, 128) ?? null,
          capexOpex: 'other',
          source: 'investment',
          investment: { connect: { id: investment.id } },
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )
      await recalculateCashSnapshots(tx)
      return { cashEntryId: cash.id, investmentId: investment.id, skipped: false }
    }

    // Payout / UPAD / investment return
    if (!investment) {
      investment = await investmentRepository.create(
        {
          investor: { connect: { id: investorId } },
          investmentAmount: 0,
          tentativeDealPercent: 0,
          givenAmount: 0,
          pendingAmount: 0,
          profitAmount: 0,
          profitPercent: 0,
          status: 'active',
          fundingMode: 'cash',
          notes: row.isUpad ? 'Created from UPAD import' : 'Created from investment return import',
          date: parseDateOnly(row.date),
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )
    } else {
      const pending = decimalToNumber(investment.pendingAmount)
      if (amount > pending + 0.0001) {
        throw new ValidationAppError(
          `UPAD/return amount exceeds remaining investment (${pending})`,
          { amount: 'Exceeds remaining' },
        )
      }
    }

    await assertCashDebitAllowed(tx, amount)

    const remarks = row.isUpad ? 'UPAD' : row.notes ?? 'Investment return'
    const cash = await cashEntryRepository.create(
      {
        date: parseDateOnly(row.date),
        title: label,
        entryType: 'debit',
        amount,
        entryClass: 'operating',
        flowType: 'expense',
        notes: remarks,
        reference: row.reference?.slice(0, 128) ?? null,
        capexOpex: 'other',
        source: 'investment',
        investment: { connect: { id: investment.id } },
        previousBalance: 0,
        balanceAfter: 0,
        createdBy: createdById ? { connect: { id: createdById } } : undefined,
      },
      tx,
    )

    await investmentTransactionRepository.create(
      {
        investment: { connect: { id: investment.id } },
        date: parseDateOnly(row.date),
        amount,
        paymentMode: 'cash',
        remarks,
        linkedCashEntry: { connect: { id: cash.id } },
      },
      tx,
    )
    await investmentService.recomputeFold(investment.id, tx)
    await recalculateCashSnapshots(tx)
    return { cashEntryId: cash.id, investmentId: investment.id, skipped: false }
  })
}
