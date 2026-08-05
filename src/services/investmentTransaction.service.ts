import type { Request } from 'express'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { investmentRepository } from '../repositories/investment.repository.js'
import { investmentTransactionRepository } from '../repositories/investmentTransaction.repository.js'
import { bankEntryRepository } from '../repositories/bankEntry.repository.js'
import { cashEntryRepository } from '../repositories/cashEntry.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { mapInvestment, mapInvestmentTransaction } from '../shared/finance/investmentDto.js'
import { decimalToNumber, parseDateOnly, round2 } from '../shared/finance/money.js'
import { NotFoundError, ValidationAppError } from '../shared/exceptions/AppError.js'
import {
  assertBankDebitAllowed,
  assertCashDebitAllowed,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from './finance/balance.service.js'
import { validateActiveBank } from './finance/financeValidation.service.js'
import { investmentService } from './investment.service.js'
import type {
  CreateInvestmentTransactionBody,
  UpdateInvestmentTransactionBody,
} from '../validators/investmentTransaction.validator.js'

function payoutLabel(investorName: string, remarks?: string | null): string {
  const who = investorName || 'Investor'
  const suffix = remarks?.trim() ? ` — ${remarks.trim()}` : ''
  return `Investment payout — ${who}${suffix}`
}

export class InvestmentTransactionService {
  async list(investmentId: string) {
    const investment = await investmentRepository.findByIdRaw(investmentId)
    if (!investment) throw new NotFoundError('Investment not found')
    const rows = await investmentTransactionRepository.listByInvestmentId(investmentId)
    return rows.map(mapInvestmentTransaction)
  }

  async create(investmentId: string, body: CreateInvestmentTransactionBody, req: Request) {
    const investment = await investmentRepository.findById(investmentId)
    if (!investment) throw new NotFoundError('Investment not found')

    const amount = round2(body.amount)
    if (body.paymentMode === 'bank') {
      if (!body.bankId) {
        throw new ValidationAppError('Select a bank for bank payment', { bankId: 'Required' })
      }
      await validateActiveBank(body.bankId)
    }

    const createdById = req.user?.id
    const investorName = investment.investor?.name ?? 'Investor'
    const label = payoutLabel(investorName, body.remarks)
    const fromStatus = investment.status
    const fromProfit = decimalToNumber(investment.profitAmount)

    const result = await prisma.$transaction(async (tx) => {
      let linkedCashEntryId: string | null = null
      let linkedBankEntryId: string | null = null

      if (body.paymentMode === 'cash') {
        await lockCashSettings(tx)
        await assertCashDebitAllowed(tx, amount)
        const ce = await cashEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType: 'debit',
            amount,
            entryClass: 'operating',
            flowType: 'expense',
            notes: body.remarks?.trim() || null,
            reference: body.referenceNumber?.trim() || null,
            capexOpex: 'other',
            source: 'investment',
            investment: { connect: { id: investmentId } },
            previousBalance: 0,
            balanceAfter: 0,
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
        linkedCashEntryId = ce.id
        await recalculateCashSnapshots(tx)
      } else {
        const bankId = body.bankId!
        await lockBankRow(tx, bankId)
        await assertBankDebitAllowed(tx, bankId, amount)
        const be = await bankEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType: 'debit',
            amount,
            entryClass: 'operating',
            flowType: 'expense',
            bank: { connect: { id: bankId } },
            notes: body.remarks?.trim() || null,
            reference: body.referenceNumber?.trim() || null,
            capexOpex: 'other',
            source: 'investment',
            investment: { connect: { id: investmentId } },
            previousBalance: 0,
            balanceAfter: 0,
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
        linkedBankEntryId = be.id
        await recalculateBankSnapshots(tx, bankId)
      }

      const transaction = await investmentTransactionRepository.create(
        {
          investment: { connect: { id: investmentId } },
          date: parseDateOnly(body.date),
          amount,
          paymentMode: body.paymentMode,
          bank: body.bankId ? { connect: { id: body.bankId } } : undefined,
          referenceNumber: body.referenceNumber?.trim() || null,
          remarks: body.remarks?.trim() || null,
          linkedCashEntry: linkedCashEntryId
            ? { connect: { id: linkedCashEntryId } }
            : undefined,
          linkedBankEntry: linkedBankEntryId
            ? { connect: { id: linkedBankEntryId } }
            : undefined,
        },
        tx,
      )

      const updatedInvestment = await investmentService.recomputeFold(investmentId, tx)
      return { transaction, updatedInvestment }
    })

    const toProfit = decimalToNumber(result.updatedInvestment.profitAmount)
    await logFinanceAudit(
      req,
      AuditAction.INVESTMENTS_TRANSACTION_CREATE,
      'investment_transaction',
      result.transaction.id,
      {
        investmentId,
        amount,
        paymentMode: body.paymentMode,
        fromStatus,
        toStatus: result.updatedInvestment.status,
      },
    )
    if (Math.abs(toProfit - fromProfit) > 0.0001) {
      await logFinanceAudit(
        req,
        AuditAction.INVESTMENTS_PROFIT_UPDATED,
        'investment',
        investmentId,
        { fromProfit, toProfit },
      )
    }
    if (fromStatus !== 'completed' && result.updatedInvestment.status === 'completed') {
      await logFinanceAudit(req, AuditAction.INVESTMENTS_CLOSED, 'investment', investmentId)
    }

    return {
      transaction: mapInvestmentTransaction(
        (await investmentTransactionRepository.findById(result.transaction.id))!,
      ),
      investment: mapInvestment(result.updatedInvestment, { includeTransactions: true }),
    }
  }

  async update(
    investmentId: string,
    transactionId: string,
    body: UpdateInvestmentTransactionBody,
    req: Request,
  ) {
    const investment = await investmentRepository.findById(investmentId)
    if (!investment) throw new NotFoundError('Investment not found')
    const existing = await investmentTransactionRepository.findByIdRaw(transactionId)
    if (!existing || existing.investmentId !== investmentId) {
      throw new NotFoundError('Transaction not found')
    }

    const amount = round2(body.amount)
    if (body.paymentMode === 'bank') {
      if (!body.bankId) {
        throw new ValidationAppError('Select a bank for bank payment', { bankId: 'Required' })
      }
      await validateActiveBank(body.bankId)
    }

    const createdById = req.user?.id
    const investorName = investment.investor?.name ?? 'Investor'
    const label = payoutLabel(investorName, body.remarks)
    const fromStatus = investment.status
    const fromProfit = decimalToNumber(investment.profitAmount)

    const result = await prisma.$transaction(async (tx) => {
      const bankIdsToRecalc = new Set<string>()

      if (existing.linkedBankEntryId) {
        const entry = await tx.bankEntry.findFirst({
          where: { id: existing.linkedBankEntryId, deletedAt: null },
        })
        if (entry) {
          await lockBankRow(tx, entry.bankId)
          await bankEntryRepository.softDelete(entry.id, tx)
          bankIdsToRecalc.add(entry.bankId)
        }
      }
      if (existing.linkedCashEntryId) {
        const entry = await tx.cashEntry.findFirst({
          where: { id: existing.linkedCashEntryId, deletedAt: null },
        })
        if (entry) {
          await lockCashSettings(tx)
          await cashEntryRepository.softDelete(entry.id, tx)
        }
      }

      let linkedCashEntryId: string | null = null
      let linkedBankEntryId: string | null = null

      if (body.paymentMode === 'cash') {
        await lockCashSettings(tx)
        await assertCashDebitAllowed(tx, amount)
        const ce = await cashEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType: 'debit',
            amount,
            entryClass: 'operating',
            flowType: 'expense',
            notes: body.remarks?.trim() || null,
            reference: body.referenceNumber?.trim() || null,
            capexOpex: 'other',
            source: 'investment',
            investment: { connect: { id: investmentId } },
            previousBalance: 0,
            balanceAfter: 0,
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
        linkedCashEntryId = ce.id
        await recalculateCashSnapshots(tx)
      } else {
        const bankId = body.bankId!
        await lockBankRow(tx, bankId)
        await assertBankDebitAllowed(tx, bankId, amount)
        const be = await bankEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType: 'debit',
            amount,
            entryClass: 'operating',
            flowType: 'expense',
            bank: { connect: { id: bankId } },
            notes: body.remarks?.trim() || null,
            reference: body.referenceNumber?.trim() || null,
            capexOpex: 'other',
            source: 'investment',
            investment: { connect: { id: investmentId } },
            previousBalance: 0,
            balanceAfter: 0,
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
        linkedBankEntryId = be.id
        bankIdsToRecalc.add(bankId)
        await recalculateBankSnapshots(tx, bankId)
      }

      for (const bankId of bankIdsToRecalc) {
        if (body.paymentMode === 'bank' && bankId === body.bankId) continue
        await recalculateBankSnapshots(tx, bankId)
      }

      const transaction = await investmentTransactionRepository.update(
        transactionId,
        {
          date: parseDateOnly(body.date),
          amount,
          paymentMode: body.paymentMode,
          bank: body.bankId ? { connect: { id: body.bankId } } : { disconnect: true },
          referenceNumber: body.referenceNumber?.trim() || null,
          remarks: body.remarks?.trim() || null,
          linkedCashEntry: linkedCashEntryId
            ? { connect: { id: linkedCashEntryId } }
            : { disconnect: true },
          linkedBankEntry: linkedBankEntryId
            ? { connect: { id: linkedBankEntryId } }
            : { disconnect: true },
        },
        tx,
      )

      const updatedInvestment = await investmentService.recomputeFold(investmentId, tx)
      return { transaction, updatedInvestment }
    })

    const toProfit = decimalToNumber(result.updatedInvestment.profitAmount)
    await logFinanceAudit(
      req,
      AuditAction.INVESTMENTS_TRANSACTION_UPDATE,
      'investment_transaction',
      transactionId,
      {
        investmentId,
        amount,
        paymentMode: body.paymentMode,
        fromStatus,
        toStatus: result.updatedInvestment.status,
      },
    )
    if (Math.abs(toProfit - fromProfit) > 0.0001) {
      await logFinanceAudit(
        req,
        AuditAction.INVESTMENTS_PROFIT_UPDATED,
        'investment',
        investmentId,
        { fromProfit, toProfit },
      )
    }
    if (fromStatus !== 'completed' && result.updatedInvestment.status === 'completed') {
      await logFinanceAudit(req, AuditAction.INVESTMENTS_CLOSED, 'investment', investmentId)
    }

    return {
      transaction: mapInvestmentTransaction(
        (await investmentTransactionRepository.findById(transactionId))!,
      ),
      investment: mapInvestment(result.updatedInvestment, { includeTransactions: true }),
    }
  }

  async remove(investmentId: string, transactionId: string, req: Request) {
    const investment = await investmentRepository.findById(investmentId)
    if (!investment) throw new NotFoundError('Investment not found')
    const existing = await investmentTransactionRepository.findByIdRaw(transactionId)
    if (!existing || existing.investmentId !== investmentId) {
      throw new NotFoundError('Transaction not found')
    }

    const fromStatus = investment.status
    const fromProfit = decimalToNumber(investment.profitAmount)

    const updatedInvestment = await prisma.$transaction(async (tx) => {
      if (existing.linkedBankEntryId) {
        const entry = await tx.bankEntry.findFirst({
          where: { id: existing.linkedBankEntryId, deletedAt: null },
        })
        if (entry) {
          await lockBankRow(tx, entry.bankId)
          await bankEntryRepository.softDelete(entry.id, tx)
          await recalculateBankSnapshots(tx, entry.bankId)
        }
      }
      if (existing.linkedCashEntryId) {
        const entry = await tx.cashEntry.findFirst({
          where: { id: existing.linkedCashEntryId, deletedAt: null },
        })
        if (entry) {
          await lockCashSettings(tx)
          await cashEntryRepository.softDelete(entry.id, tx)
          await recalculateCashSnapshots(tx)
        }
      }

      await investmentTransactionRepository.softDelete(transactionId, tx)
      return investmentService.recomputeFold(investmentId, tx)
    })

    const toProfit = decimalToNumber(updatedInvestment.profitAmount)
    await logFinanceAudit(
      req,
      AuditAction.INVESTMENTS_TRANSACTION_DELETE,
      'investment_transaction',
      transactionId,
      {
        investmentId,
        fromStatus,
        toStatus: updatedInvestment.status,
      },
    )
    if (Math.abs(toProfit - fromProfit) > 0.0001) {
      await logFinanceAudit(
        req,
        AuditAction.INVESTMENTS_PROFIT_UPDATED,
        'investment',
        investmentId,
        { fromProfit, toProfit },
      )
    }

    return {
      investment: mapInvestment(updatedInvestment, { includeTransactions: true }),
    }
  }
}

export const investmentTransactionService = new InvestmentTransactionService()
