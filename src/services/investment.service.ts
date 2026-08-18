import type { Request } from 'express'
import type { Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { investmentRepository } from '../repositories/investment.repository.js'
import { investmentTransactionRepository } from '../repositories/investmentTransaction.repository.js'
import { investorRepository } from '../repositories/investor.repository.js'
import { bankEntryRepository } from '../repositories/bankEntry.repository.js'
import { cashEntryRepository } from '../repositories/cashEntry.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { mapInvestment } from '../shared/finance/investmentDto.js'
import { decimalToNumber, parseDateOnly, round2 } from '../shared/finance/money.js'
import { NotFoundError, ValidationAppError } from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import { validateActiveBank } from './finance/financeValidation.service.js'
import {
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from './finance/balance.service.js'
import {
  foldTransactions,
  pendingAmountOf,
} from './investment/computeInvestment.js'
import type {
  CreateInvestmentBody,
  ListInvestmentsQuery,
  UpdateInvestmentBody,
} from '../validators/investment.validator.js'

function buildWhere(query: ListInvestmentsQuery): Prisma.InvestmentWhereInput {
  const search = query.search?.trim()
  return {
    ...(query.investorId ? { investorId: query.investorId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.fromDate || query.toDate
      ? {
          date: {
            ...(query.fromDate ? { gte: parseDateOnly(query.fromDate) } : {}),
            ...(query.toDate ? { lte: parseDateOnly(query.toDate) } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { notes: { contains: search, mode: 'insensitive' as const } },
            { investor: { name: { contains: search, mode: 'insensitive' as const } } },
            { investor: { phone: { contains: search, mode: 'insensitive' as const } } },
          ],
        }
      : {}),
  }
}

export class InvestmentService {
  async list(query: ListInvestmentsQuery) {
    const where = buildWhere(query)
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await investmentRepository.list(where, skip, query.limit, orderBy)
    return paginatedResult(
      rows.map((r) => mapInvestment(r, { includeTransactions: false })),
      query.page,
      query.limit,
      total,
    )
  }

  async getById(id: string) {
    const row = await investmentRepository.findById(id)
    if (!row) throw new NotFoundError('Investment not found')
    return mapInvestment(row, { includeTransactions: true, includeDerived: true })
  }

  async create(body: CreateInvestmentBody, req: Request) {
    const investor = await investorRepository.findById(body.investorId)
    if (!investor) throw new NotFoundError('Investor not found')
    if (investor.status !== 'active') {
      throw new ValidationAppError('Investor must be active', { investorId: 'Inactive' })
    }

    const fundingMode = body.fundingMode
    const bankId = fundingMode === 'bank' ? body.bankId ?? null : null
    if (fundingMode === 'bank') {
      if (!bankId) {
        throw new ValidationAppError('Select a bank for bank funding', { bankId: 'Required' })
      }
      await validateActiveBank(bankId)
    }

    const amount = round2(body.investmentAmount)
    const tentativeDealPercent = round2(body.tentativeDealPercent ?? 0)
    const createdById = req.user?.id

    const row = await investmentRepository.create({
      investor: { connect: { id: body.investorId } },
      investmentAmount: amount,
      tentativeDealPercent,
      givenAmount: 0,
      pendingAmount: amount,
      profitAmount: 0,
      profitPercent: 0,
      status: 'active',
      fundingMode,
      bank: bankId ? { connect: { id: bankId } } : undefined,
      notes: body.notes?.trim() || null,
      date: parseDateOnly(body.date),
      endDate: body.endDate ? parseDateOnly(body.endDate) : null,
      createdBy: createdById ? { connect: { id: createdById } } : undefined,
    })

    await logFinanceAudit(req, AuditAction.INVESTMENTS_CREATE, 'investment', row.id, {
      investorId: body.investorId,
      investmentAmount: amount,
    })

    const full = await investmentRepository.findById(row.id)
    return mapInvestment(full!, { includeTransactions: true })
  }

  async update(id: string, body: UpdateInvestmentBody, req: Request) {
    const current = await investmentRepository.findById(id)
    if (!current) throw new NotFoundError('Investment not found')

    const investorId = body.investorId ?? current.investorId
    if (body.investorId && body.investorId !== current.investorId) {
      const investor = await investorRepository.findById(body.investorId)
      if (!investor) throw new NotFoundError('Investor not found')
    }

    const fundingMode = body.fundingMode ?? current.fundingMode
    let bankId =
      body.bankId !== undefined
        ? body.bankId
        : fundingMode === 'bank'
          ? current.bankId
          : null
    if (fundingMode === 'cash') bankId = null
    if (fundingMode === 'bank') {
      if (!bankId) {
        throw new ValidationAppError('Select a bank for bank funding', { bankId: 'Required' })
      }
      await validateActiveBank(bankId)
    }

    const amount = round2(body.investmentAmount ?? decimalToNumber(current.investmentAmount))
    const tentativeDealPercent = round2(
      body.tentativeDealPercent ?? decimalToNumber(current.tentativeDealPercent),
    )
    const fromStatus = current.status
    const fromProfit = decimalToNumber(current.profitAmount)

    const date =
      body.date !== undefined ? parseDateOnly(body.date) : current.date
    const endDate =
      body.endDate !== undefined
        ? body.endDate
          ? parseDateOnly(body.endDate)
          : null
        : current.endDate

    if (endDate && date && endDate < date) {
      throw new ValidationAppError('End date must be on or after start date', {
        endDate: 'Invalid',
      })
    }

    await investmentRepository.update(id, {
      investor: { connect: { id: investorId } },
      investmentAmount: amount,
      tentativeDealPercent,
      fundingMode,
      bank: bankId ? { connect: { id: bankId } } : { disconnect: true },
      ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
      ...(body.date !== undefined ? { date } : {}),
      ...(body.endDate !== undefined ? { endDate } : {}),
    })

    const updated = await this.recomputeFold(id)
    const toProfit = decimalToNumber(updated.profitAmount)

    await logFinanceAudit(req, AuditAction.INVESTMENTS_UPDATE, 'investment', id, {
      fromStatus,
      toStatus: updated.status,
    })
    if (Math.abs(toProfit - fromProfit) > 0.0001) {
      await logFinanceAudit(req, AuditAction.INVESTMENTS_PROFIT_UPDATED, 'investment', id, {
        fromProfit,
        toProfit,
      })
    }
    if (fromStatus !== 'completed' && updated.status === 'completed') {
      await logFinanceAudit(req, AuditAction.INVESTMENTS_CLOSED, 'investment', id)
    }

    return mapInvestment(updated, { includeTransactions: true })
  }

  async remove(id: string, req: Request) {
    const current = await investmentRepository.findById(id)
    if (!current) throw new NotFoundError('Investment not found')

    const bankIdsToRecalc = new Set<string>()

    await prisma.$transaction(async (tx) => {
      for (const t of current.transactions) {
        if (t.linkedBankEntryId) {
          const entry = await tx.bankEntry.findFirst({
            where: { id: t.linkedBankEntryId, deletedAt: null },
          })
          if (entry) {
            await lockBankRow(tx, entry.bankId)
            await bankEntryRepository.softDelete(entry.id, tx)
            bankIdsToRecalc.add(entry.bankId)
          }
        }
        if (t.linkedCashEntryId) {
          const entry = await tx.cashEntry.findFirst({
            where: { id: t.linkedCashEntryId, deletedAt: null },
          })
          if (entry) {
            await lockCashSettings(tx)
            await cashEntryRepository.softDelete(entry.id, tx)
          }
        }
      }

      await investmentTransactionRepository.softDeleteByInvestmentId(id, tx)
      await investmentRepository.softDelete(id, tx)

      for (const bankId of bankIdsToRecalc) {
        await recalculateBankSnapshots(tx, bankId)
      }
      if (current.transactions.some((t) => t.linkedCashEntryId)) {
        await recalculateCashSnapshots(tx)
      }
    })

    await logFinanceAudit(req, AuditAction.INVESTMENTS_DELETE, 'investment', id, {
      fromStatus: current.status,
    })
  }

  async recomputeFold(
    investmentId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx
    const investment = await investmentRepository.findByIdRaw(investmentId, client)
    if (!investment) throw new NotFoundError('Investment not found')

    const txs = await investmentTransactionRepository.listByInvestmentId(investmentId, client)
    const amount = decimalToNumber(investment.investmentAmount)
    const folded = foldTransactions(
      amount,
      txs.map((t) => ({
        id: t.id,
        date: t.date,
        createdAt: t.createdAt,
        amount: decimalToNumber(t.amount),
      })),
    )

    for (const row of folded.rows) {
      await investmentTransactionRepository.update(
        row.id,
        {
          runningGivenAmount: row.runningGivenAmount,
          runningPendingAmount: row.runningPendingAmount,
          runningProfitAmount: row.runningProfitAmount,
        },
        client,
      )
    }

    // Reset summary when no txs
    const givenAmount = folded.givenAmount
    const pendingAmount =
      txs.length === 0 ? pendingAmountOf(amount, 0) : folded.pendingAmount

    await investmentRepository.update(
      investmentId,
      {
        givenAmount,
        pendingAmount,
        profitAmount: folded.profitAmount,
        profitPercent: folded.profitPercent,
        status: folded.status,
      },
      client,
    )

    const updated = await investmentRepository.findById(investmentId, client)
    if (!updated) throw new NotFoundError('Investment not found')
    return updated
  }
}

export const investmentService = new InvestmentService()
