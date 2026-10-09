import type { Prisma } from '@prisma/client'
import { prisma } from '../../database/prisma.client.js'
import { decimalToNumber, parseDateOnly, round2 } from '../../shared/finance/money.js'
import { ValidationAppError } from '../../shared/exceptions/AppError.js'
import { cashEntryRepository } from '../../repositories/cashEntry.repository.js'
import { bankEntryRepository } from '../../repositories/bankEntry.repository.js'
import { investmentRepository } from '../../repositories/investment.repository.js'
import { investmentTransactionRepository } from '../../repositories/investmentTransaction.repository.js'
import {
  assertBankDebitAllowed,
  assertCashDebitAllowed,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from '../finance/balance.service.js'
import { investmentService } from '../investment.service.js'
import type { ValidatedInvestmentImportRow } from './types.js'

type BankCreate = Parameters<typeof bankEntryRepository.create>[0]
type CashCreate = Parameters<typeof cashEntryRepository.create>[0]

function ledgerLabel(row: ValidatedInvestmentImportRow, investorName: string): string {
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

async function findImportedLedgerDuplicate(
  opts: {
    fundingMode: 'bank' | 'cash'
    date: string
    title: string
    amount: number
    entryType: 'credit' | 'debit'
    bankId?: string
  },
  tx: Prisma.TransactionClient,
) {
  if (opts.fundingMode === 'bank') {
    return tx.bankEntry.findFirst({
      where: {
        deletedAt: null,
        source: 'investment',
        date: parseDateOnly(opts.date),
        title: { equals: opts.title, mode: 'insensitive' },
        amount: opts.amount,
        entryType: opts.entryType,
        ...(opts.bankId ? { bankId: opts.bankId } : {}),
      },
      select: { id: true, investmentId: true },
    })
  }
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
  entryId: string
  /** @deprecated use entryId — kept for bank worker log compatibility */
  cashEntryId: string
  bankEntryId?: string
  investmentId: string
  skipped: boolean
}

/**
 * Persist one Investment/Investor/UPAD Excel row as Investment + Bank or Cash ledger
 * inside a single transaction.
 */
export async function processInvestmentImportRow(
  row: ValidatedInvestmentImportRow,
  createdById: string | null,
  opts: { checkDuplicates?: boolean } = {},
): Promise<InvestmentImportPersistResult> {
  const checkDuplicates = opts.checkDuplicates ?? true
  if (!row.investorId) {
    throw new ValidationAppError('Investor is not mapped', { investorId: 'Required' })
  }

  const fundingMode = row.fundingMode ?? 'cash'
  if (fundingMode === 'bank' && !row.bankId) {
    throw new ValidationAppError('Bank Type is not resolved', { bankId: 'Required' })
  }

  const investorId = row.investorId
  const amount = round2(row.amount)

  return prisma.$transaction(async (tx) => {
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

    const label = ledgerLabel(row, investor.name)
    const isPayout = row.operation === 'expense' || row.isUpad
    const entryType = isPayout ? 'debit' : 'credit'

    let investment = await findOpenInvestment(investorId, tx)

    const dup = checkDuplicates
      ? await findImportedLedgerDuplicate(
          {
            fundingMode,
            date: row.date,
            title: label,
            amount,
            entryType,
            bankId: row.bankId,
          },
          tx,
        )
      : null
    if (dup) {
      return {
        entryId: dup.id,
        cashEntryId: dup.id,
        bankEntryId: fundingMode === 'bank' ? dup.id : undefined,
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
            fundingMode,
            bank:
              fundingMode === 'bank' && row.bankId
                ? { connect: { id: row.bankId } }
                : undefined,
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

      const entryId = await createInvestmentLedgerEntry(
        {
          row,
          label,
          entryType: 'credit',
          flowType: 'income',
          amount,
          investmentId: investment.id,
          createdById,
          remarks: row.notes ?? null,
        },
        tx,
      )
      return {
        entryId,
        cashEntryId: entryId,
        bankEntryId: fundingMode === 'bank' ? entryId : undefined,
        investmentId: investment.id,
        skipped: false,
      }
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
          fundingMode,
          bank:
            fundingMode === 'bank' && row.bankId
              ? { connect: { id: row.bankId } }
              : undefined,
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

    const remarks = row.isUpad ? 'UPAD' : row.notes ?? 'Investment return'
    const entryId = await createInvestmentLedgerEntry(
      {
        row,
        label,
        entryType: 'debit',
        flowType: 'expense',
        amount,
        investmentId: investment.id,
        createdById,
        remarks,
      },
      tx,
    )

    await investmentTransactionRepository.create(
      {
        investment: { connect: { id: investment.id } },
        date: parseDateOnly(row.date),
        amount,
        paymentMode: fundingMode,
        bank:
          fundingMode === 'bank' && row.bankId
            ? { connect: { id: row.bankId } }
            : undefined,
        remarks,
        linkedCashEntry:
          fundingMode === 'cash' ? { connect: { id: entryId } } : undefined,
        linkedBankEntry:
          fundingMode === 'bank' ? { connect: { id: entryId } } : undefined,
      },
      tx,
    )
    await investmentService.recomputeFold(investment.id, tx)
    return {
      entryId,
      cashEntryId: entryId,
      bankEntryId: fundingMode === 'bank' ? entryId : undefined,
      investmentId: investment.id,
      skipped: false,
    }
  })
}

async function createInvestmentLedgerEntry(
  opts: {
    row: ValidatedInvestmentImportRow
    label: string
    entryType: 'credit' | 'debit'
    flowType: 'income' | 'expense'
    amount: number
    investmentId: string
    createdById: string | null
    remarks?: string | null
  },
  tx: Prisma.TransactionClient,
): Promise<string> {
  const { row, label, entryType, flowType, amount, investmentId, createdById, remarks } = opts
  const fundingMode = row.fundingMode ?? 'cash'

  if (fundingMode === 'bank') {
    const bankId = row.bankId!
    await lockBankRow(tx, bankId)
    if (entryType === 'debit') {
      await assertBankDebitAllowed(tx, bankId, amount)
    }
    const bank = await bankEntryRepository.create(
      {
        date: parseDateOnly(row.date),
        title: label,
        entryType,
        amount,
        entryClass: 'operating',
        flowType,
        bank: { connect: { id: bankId } },
        notes: remarks ?? null,
        reference: row.reference?.slice(0, 128) ?? null,
        capexOpex: 'other',
        source: 'investment',
        investment: { connect: { id: investmentId } },
        previousBalance: 0,
        balanceAfter: 0,
        createdBy: createdById ? { connect: { id: createdById } } : undefined,
      } as unknown as BankCreate,
      tx,
    )
    await recalculateBankSnapshots(tx, bankId)
    return bank.id
  }

  await lockCashSettings(tx)
  if (entryType === 'debit') {
    await assertCashDebitAllowed(tx, amount)
  }
  const cash = await cashEntryRepository.create(
    {
      date: parseDateOnly(row.date),
      title: label,
      entryType,
      amount,
      entryClass: 'operating',
      flowType,
      notes: remarks ?? null,
      reference: row.reference?.slice(0, 128) ?? null,
      capexOpex: 'other',
      source: 'investment',
      investment: { connect: { id: investmentId } },
      previousBalance: 0,
      balanceAfter: 0,
      createdBy: createdById ? { connect: { id: createdById } } : undefined,
    } as unknown as CashCreate,
    tx,
  )
  await recalculateCashSnapshots(tx)
  return cash.id
}
