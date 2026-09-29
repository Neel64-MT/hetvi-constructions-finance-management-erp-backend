import type { Request } from 'express'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import {
  bankEntryInclude,
  bankEntryRepository,
} from '../repositories/bankEntry.repository.js'
import {
  cashEntryInclude,
  cashEntryRepository,
} from '../repositories/cashEntry.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { mapBankEntry, mapCashEntry, type LedgerEntryDto } from '../shared/finance/ledgerDto.js'
import { decimalToNumber, parseDateOnly, round2 } from '../shared/finance/money.js'
import { isRefundEligible, refundLegFor } from '../shared/finance/refundEligibility.js'
import type { CreateRefundBody } from '../validators/refund.validator.js'
import { invalidateDashboardCache } from './common/cache/index.js'
import {
  assertBankDebitAllowed,
  assertCashDebitAllowed,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from './finance/balance.service.js'
import {
  findRefundableEntryById,
  resolveRegisterTypeForRefundable,
} from './finance/expenseQuery.service.js'

export type RefundResult = {
  refund: LedgerEntryDto
  refundedTotal: number
  remainingRefundable: number
}

export type RefundListResult = {
  refunds: LedgerEntryDto[]
  expenseAmount: number
  refundedTotal: number
  remainingRefundable: number
}

async function sumRefundedAmount(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  expenseId: string,
  register: 'bank' | 'cash',
): Promise<number> {
  if (register === 'bank') {
    const agg = await tx.bankEntry.aggregate({
      where: { refundOfEntryId: expenseId, deletedAt: null, source: 'refund' },
      _sum: { amount: true },
    })
    return agg._sum.amount ? decimalToNumber(agg._sum.amount) : 0
  }
  const agg = await tx.cashEntry.aggregate({
    where: { refundOfEntryId: expenseId, deletedAt: null, source: 'refund' },
    _sum: { amount: true },
  })
  return agg._sum.amount ? decimalToNumber(agg._sum.amount) : 0
}

async function assertRefundEligible(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  original: { source: string; billId: string | null; refundApply: boolean },
): Promise<void> {
  if (original.source === 'bill' && !original.billId) {
    throw new ConflictError('Bill-linked entry is not enabled for refunds')
  }
  const bill =
    original.source === 'bill' && original.billId
      ? await tx.bill.findFirst({
          where: { id: original.billId, deletedAt: null },
          select: { refundApply: true },
        })
      : null
  if (!isRefundEligible(original.source, bill, original)) {
    throw new ConflictError(
      original.source === 'bill'
        ? 'Refund is not enabled for this bill'
        : 'Refund is not enabled for this entry',
    )
  }
}

export class RefundService {
  async create(expenseId: string, body: CreateRefundBody, req: Request): Promise<RefundResult> {
    const expense = await findRefundableEntryById(expenseId)
    if (!expense) throw new NotFoundError('Entry not found')

    const register = await resolveRegisterTypeForRefundable(expenseId)
    if (!register) throw new NotFoundError('Entry not found')

    const amount = round2(body.amount)
    const title = body.title?.trim() || `Refund — ${expense.title}`
    const createdById = req.user?.id

    const result = await prisma.$transaction(async (tx) => {
      if (register === 'bank') {
        const expenseRow = await tx.bankEntry.findFirstOrThrow({
          where: { id: expenseId, deletedAt: null },
          include: { entrySubCategories: { select: { subCategoryId: true } } },
        })
        await assertRefundEligible(tx, expenseRow)
        const leg = refundLegFor(expenseRow)
        await lockBankRow(tx, expenseRow.bankId)
        if (leg.entryType === 'debit') {
          await assertBankDebitAllowed(tx, expenseRow.bankId, amount)
        }
        const refundedSoFar = await sumRefundedAmount(tx, expenseId, 'bank')
        const expenseAmount = decimalToNumber(expenseRow.amount)
        const remaining = round2(expenseAmount - refundedSoFar)
        if (amount > remaining + 0.0001) {
          throw new ConflictError('Refund amount exceeds remaining refundable amount', {
            remaining,
            requested: amount,
          })
        }
        const subIds = expenseRow.entrySubCategories.map((s) => s.subCategoryId)
        const created = await bankEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title,
            entryType: leg.entryType,
            amount,
            entryClass: 'operating',
            flowType: leg.flowType,
            bank: { connect: { id: expenseRow.bankId } },
            category: expenseRow.categoryId ? { connect: { id: expenseRow.categoryId } } : undefined,
            entrySubCategories: subIds.length
              ? { create: subIds.map((subCategoryId) => ({ subCategory: { connect: { id: subCategoryId } } })) }
              : undefined,
            reference: body.reference?.trim() || null,
            notes: body.remarks?.trim() || null,
            source: 'refund',
            refundOfEntry: { connect: { id: expenseId } },
            previousBalance: 0,
            balanceAfter: 0,
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
        await recalculateBankSnapshots(tx, expenseRow.bankId)
        const row = await tx.bankEntry.findUniqueOrThrow({
          where: { id: created.id },
          include: bankEntryInclude,
        })
        const newRefundedTotal = round2(refundedSoFar + amount)
        return {
          refund: mapBankEntry(row),
          refundedTotal: newRefundedTotal,
          remainingRefundable: round2(expenseAmount - newRefundedTotal),
        }
      }

      const expenseRow = await tx.cashEntry.findFirstOrThrow({
        where: { id: expenseId, deletedAt: null },
        include: { entrySubCategories: { select: { subCategoryId: true } } },
      })
      await assertRefundEligible(tx, expenseRow)
      const leg = refundLegFor(expenseRow)
      await lockCashSettings(tx)
      if (leg.entryType === 'debit') {
        await assertCashDebitAllowed(tx, amount)
      }
      const refundedSoFar = await sumRefundedAmount(tx, expenseId, 'cash')
      const expenseAmount = decimalToNumber(expenseRow.amount)
      const remaining = round2(expenseAmount - refundedSoFar)
      if (amount > remaining + 0.0001) {
        throw new ConflictError('Refund amount exceeds remaining refundable amount', {
          remaining,
          requested: amount,
        })
      }
      const subIds = expenseRow.entrySubCategories.map((s) => s.subCategoryId)
      const created = await cashEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: leg.entryType,
          amount,
          entryClass: 'operating',
          flowType: leg.flowType,
          category: expenseRow.categoryId ? { connect: { id: expenseRow.categoryId } } : undefined,
          entrySubCategories: subIds.length
            ? { create: subIds.map((subCategoryId) => ({ subCategory: { connect: { id: subCategoryId } } })) }
            : undefined,
          site: expenseRow.siteId ? { connect: { id: expenseRow.siteId } } : undefined,
          reference: body.reference?.trim() || null,
          notes: body.remarks?.trim() || null,
          source: 'refund',
          refundOfEntry: { connect: { id: expenseId } },
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )
      await recalculateCashSnapshots(tx)
      const row = await tx.cashEntry.findUniqueOrThrow({
        where: { id: created.id },
        include: cashEntryInclude,
      })
      const newRefundedTotal = round2(refundedSoFar + amount)
      return {
        refund: mapCashEntry(row),
        refundedTotal: newRefundedTotal,
        remainingRefundable: round2(expenseAmount - newRefundedTotal),
      }
    })

    await logFinanceAudit(req, AuditAction.FINANCE_REFUND, 'expense_refund', expenseId, {
      refundId: result.refund.id,
      amount,
      register,
    })
    void invalidateDashboardCache()
    return result
  }

  async list(expenseId: string): Promise<RefundListResult> {
    const expense = await findRefundableEntryById(expenseId)
    if (!expense) throw new NotFoundError('Entry not found')

    const register = await resolveRegisterTypeForRefundable(expenseId)
    if (!register) throw new NotFoundError('Entry not found')

    if (register === 'bank') {
      const [refundRows, expenseRow] = await Promise.all([
        prisma.bankEntry.findMany({
          where: { refundOfEntryId: expenseId, deletedAt: null, source: 'refund' },
          orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
          include: bankEntryInclude,
        }),
        prisma.bankEntry.findFirstOrThrow({ where: { id: expenseId, deletedAt: null } }),
      ])
      const expenseAmount = decimalToNumber(expenseRow.amount)
      const refundedTotal = round2(
        refundRows.reduce((sum, r) => sum + decimalToNumber(r.amount), 0),
      )
      return {
        refunds: refundRows.map(mapBankEntry),
        expenseAmount,
        refundedTotal,
        remainingRefundable: round2(expenseAmount - refundedTotal),
      }
    }

    const [refundRows, expenseRow] = await Promise.all([
      prisma.cashEntry.findMany({
        where: { refundOfEntryId: expenseId, deletedAt: null, source: 'refund' },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
        include: cashEntryInclude,
      }),
      prisma.cashEntry.findFirstOrThrow({ where: { id: expenseId, deletedAt: null } }),
    ])
    const expenseAmount = decimalToNumber(expenseRow.amount)
    const refundedTotal = round2(
      refundRows.reduce((sum, r) => sum + decimalToNumber(r.amount), 0),
    )
    return {
      refunds: refundRows.map(mapCashEntry),
      expenseAmount,
      refundedTotal,
      remainingRefundable: round2(expenseAmount - refundedTotal),
    }
  }

  async hasRefunds(expenseId: string, register: 'bank' | 'cash'): Promise<boolean> {
    if (register === 'bank') {
      const row = await prisma.bankEntry.findFirst({
        where: { refundOfEntryId: expenseId, deletedAt: null },
        select: { id: true },
      })
      return row != null
    }
    const row = await prisma.cashEntry.findFirst({
      where: { refundOfEntryId: expenseId, deletedAt: null },
      select: { id: true },
    })
    return row != null
  }
}

export const refundService = new RefundService()
