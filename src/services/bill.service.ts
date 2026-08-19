import type { Request } from 'express'
import type { Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { billRepository, type BillWithRelations } from '../repositories/bill.repository.js'
import { billSettlementRepository } from '../repositories/billSettlement.repository.js'
import { bankEntryRepository } from '../repositories/bankEntry.repository.js'
import { cashEntryRepository } from '../repositories/cashEntry.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { mapBill } from '../shared/finance/billDto.js'
import { parseDateOnly, round2 } from '../shared/finance/money.js'
import {
  ConflictError,
  NotFoundError,
  ValidationAppError,
} from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import { validateAgencyDistrict } from './finance/financeValidation.service.js'
import {
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from './finance/balance.service.js'
import {
  assertAmountsWithinTolerance,
  billStatusFor,
  computeBill,
} from './bill/computeBill.js'
import type { BulkDeleteBillsBody, CreateBillBody, ListBillsQuery, UpdateBillBody } from '../validators/bill.validator.js'

function buildBillWhere(query: ListBillsQuery): Prisma.BillWhereInput {
  const search = query.search?.trim()
  return {
    ...(query.direction ? { direction: query.direction } : {}),
    ...(query.agencyId ? { agencyId: query.agencyId } : {}),
    ...(query.districtId ? { districtId: query.districtId } : {}),
    ...(query.siteName
      ? { siteName: { equals: query.siteName, mode: 'insensitive' as const } }
      : {}),
    ...(query.billKind ? { billKind: query.billKind } : {}),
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
            { billNumber: { contains: search, mode: 'insensitive' as const } },
            { reference: { contains: search, mode: 'insensitive' as const } },
            { notes: { contains: search, mode: 'insensitive' as const } },
            { siteName: { contains: search, mode: 'insensitive' as const } },
            { itemName: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  }
}

export class BillService {
  async list(query: ListBillsQuery) {
    const where = buildBillWhere(query)
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await billRepository.list(where, skip, query.limit, orderBy)
    return paginatedResult(
      rows.map((r) => mapBill(r, { includeSettlements: false })),
      query.page,
      query.limit,
      total,
    )
  }

  async getById(id: string) {
    const row = await billRepository.findById(id)
    if (!row) throw new NotFoundError('Bill not found')
    return mapBill(row)
  }

  async create(body: CreateBillBody, req: Request) {
    const billNumber = body.billNumber.trim()
    await this.assertUniqueBillNumber(billNumber)

    const billKind = body.billKind
    const tdsPercent = body.tdsPercent ?? 0
    const gstPercent = body.gstPercent ?? 0
    const commissionPercent = body.commissionPercent ?? 0
    const commissionBase = body.commissionBase ?? 'total'
    const math = computeBill({
      netAmount: body.netAmount,
      gstPercent,
      commissionPercent,
      tdsPercent,
      commissionBase,
    })

    try {
      assertAmountsWithinTolerance(body, math, body.netAmount)
    } catch (e) {
      const err = e as Error & { field?: string; expected?: number; received?: number }
      throw new ValidationAppError(err.message || 'Amount validation failed', {
        [err.field ?? 'amount']: `Expected ${err.expected}, received ${err.received}`,
      })
    }

    const geo = await validateAgencyDistrict(body.agencyId, body.districtId)
    const createdById = req.user?.id
    const status = billStatusFor(math.initialDueAmount, math.initialDueAmount)

    const direction = body.direction ?? 'inward'
    const created = await billRepository.create({
      direction,
      date: parseDateOnly(body.date),
      billNumber,
      reference: body.reference?.trim() || null,
      agency: geo.agencyId ? { connect: { id: geo.agencyId } } : undefined,
      district: geo.districtId ? { connect: { id: geo.districtId } } : undefined,
      siteName: body.siteName?.trim() || null,
      itemName: body.itemName?.trim() || null,
      netAmount: round2(body.netAmount),
      gstPercent,
      gstAmount: math.gstAmount,
      totalAmount: math.totalAmount,
      commissionPercent,
      commissionAmount: math.commissionAmount,
      commissionBase,
      tdsPercent,
      tdsAmount: math.tdsAmount,
      billKind,
      initialDueAmount: math.initialDueAmount,
      remainingAmount: math.initialDueAmount,
      status,
      refundApply: body.refundApply,
      notes: body.notes?.trim() || null,
      createdBy: createdById ? { connect: { id: createdById } } : undefined,
    })

    const row = await billRepository.findById(created.id)
    await logFinanceAudit(req, AuditAction.BILLS_CREATE, 'bill', created.id, {
      billNumber,
      status,
    })
    return mapBill(row!)
  }

  async update(id: string, body: UpdateBillBody, req: Request) {
    const current = await billRepository.findById(id)
    if (!current) throw new NotFoundError('Bill not found')

    const hasSettlements = current.settlements.length > 0
    if (body.date !== undefined && hasSettlements) {
      throw new ConflictError('Bill date cannot be changed when settlements exist')
    }

    const billNumber = body.billNumber !== undefined ? body.billNumber.trim() : current.billNumber
    if (body.billNumber !== undefined) {
      await this.assertUniqueBillNumber(billNumber, id)
    }

    const billKind = body.billKind ?? current.billKind
    const netAmount =
      body.netAmount !== undefined ? body.netAmount : current.netAmount.toNumber()
    const gstPercent =
      body.gstPercent !== undefined ? body.gstPercent : current.gstPercent.toNumber()
    const commissionPercent =
      body.commissionPercent !== undefined
        ? body.commissionPercent
        : current.commissionPercent.toNumber()
    const commissionBase =
      body.commissionBase !== undefined ? body.commissionBase : current.commissionBase
    const tdsPercent =
      body.tdsPercent !== undefined ? body.tdsPercent : current.tdsPercent.toNumber()

    const math = computeBill({ netAmount, gstPercent, commissionPercent, tdsPercent, commissionBase })

    try {
      assertAmountsWithinTolerance(
        {
          netAmount: body.netAmount,
          gstAmount: body.gstAmount,
          totalAmount: body.totalAmount,
          commissionAmount: body.commissionAmount,
          tdsAmount: body.tdsAmount,
          initialDueAmount: body.initialDueAmount,
        },
        math,
        netAmount,
      )
    } catch (e) {
      const err = e as Error & { field?: string; expected?: number; received?: number }
      throw new ValidationAppError(err.message || 'Amount validation failed', {
        [err.field ?? 'amount']: `Expected ${err.expected}, received ${err.received}`,
      })
    }

    const geo = await validateAgencyDistrict(
      body.agencyId !== undefined ? body.agencyId : current.agencyId,
      body.districtId !== undefined ? body.districtId : current.districtId,
    )

    const settled = await billSettlementRepository.settledTotal(id)
    const remaining = round2(math.initialDueAmount - settled)
    if (remaining < -0.001) {
      throw new ConflictError('Updated due amount is less than settled total', {
        initialDueAmount: math.initialDueAmount,
        settled,
      })
    }
    const fromStatus = current.status
    const status = billStatusFor(math.initialDueAmount, remaining)

    await billRepository.update(id, {
      ...(body.date !== undefined ? { date: parseDateOnly(body.date) } : {}),
      billNumber,
      ...(body.reference !== undefined ? { reference: body.reference?.trim() || null } : {}),
      agency: geo.agencyId ? { connect: { id: geo.agencyId } } : { disconnect: true },
      district: geo.districtId ? { connect: { id: geo.districtId } } : { disconnect: true },
      ...(body.siteName !== undefined ? { siteName: body.siteName?.trim() || null } : {}),
      ...(body.itemName !== undefined ? { itemName: body.itemName?.trim() || null } : {}),
      netAmount: round2(netAmount),
      gstPercent,
      gstAmount: math.gstAmount,
      totalAmount: math.totalAmount,
      commissionPercent,
      commissionAmount: math.commissionAmount,
      commissionBase,
      tdsPercent,
      tdsAmount: math.tdsAmount,
      billKind,
      initialDueAmount: math.initialDueAmount,
      remainingAmount: remaining,
      status,
      ...(body.refundApply !== undefined ? { refundApply: body.refundApply } : {}),
      ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
    })

    const row = await billRepository.findById(id)
    await logFinanceAudit(req, AuditAction.BILLS_UPDATE, 'bill', id, {
      fromStatus,
      toStatus: status,
    })
    return mapBill(row!)
  }

  async remove(id: string, req: Request) {
    const current = await billRepository.findById(id)
    if (!current) throw new NotFoundError('Bill not found')

    const settlementEntryIds = current.settlements.flatMap((s) =>
      [s.linkedBankEntryId, s.linkedCashEntryId].filter((v): v is string => v != null),
    )
    if (settlementEntryIds.length) {
      const [bankRefund, cashRefund] = await Promise.all([
        prisma.bankEntry.findFirst({
          where: { refundOfEntryId: { in: settlementEntryIds }, deletedAt: null },
          select: { id: true },
        }),
        prisma.cashEntry.findFirst({
          where: { refundOfEntryId: { in: settlementEntryIds }, deletedAt: null },
          select: { id: true },
        }),
      ])
      if (bankRefund || cashRefund) {
        throw new ConflictError('Delete the refunds recorded against this bill first')
      }
    }

    const bankIdsToRecalc = new Set<string>()

    await prisma.$transaction(async (tx) => {
      for (const s of current.settlements) {
        if (s.linkedBankEntryId) {
          const entry = await tx.bankEntry.findFirst({
            where: { id: s.linkedBankEntryId, deletedAt: null },
          })
          if (entry) {
            await lockBankRow(tx, entry.bankId)
            await bankEntryRepository.softDelete(entry.id, tx)
            bankIdsToRecalc.add(entry.bankId)
          }
        }
        if (s.linkedCashEntryId) {
          const entry = await tx.cashEntry.findFirst({
            where: { id: s.linkedCashEntryId, deletedAt: null },
          })
          if (entry) {
            await lockCashSettings(tx)
            await cashEntryRepository.softDelete(entry.id, tx)
          }
        }
      }

      await billSettlementRepository.softDeleteByBillId(id, tx)
      await billRepository.softDelete(id, tx)

      for (const bankId of bankIdsToRecalc) {
        await recalculateBankSnapshots(tx, bankId)
      }
      if (current.settlements.some((s) => s.linkedCashEntryId)) {
        await recalculateCashSnapshots(tx)
      }
    })

    await logFinanceAudit(req, AuditAction.BILLS_DELETE, 'bill', id, {
      billNumber: current.billNumber,
      fromStatus: current.status,
    })
  }

  async removeMany(body: BulkDeleteBillsBody, req: Request) {
    let ids: string[] = []
    if (body.ids?.length) {
      ids = [...new Set(body.ids)]
    } else if (body.agencyIds?.length) {
      const where: Prisma.BillWhereInput = {
        agencyId: { in: body.agencyIds },
        ...(body.direction ? { direction: body.direction } : {}),
        ...(body.siteName
          ? { siteName: { equals: body.siteName, mode: 'insensitive' as const } }
          : {}),
        ...(body.fromDate || body.toDate
          ? {
              date: {
                ...(body.fromDate ? { gte: parseDateOnly(body.fromDate) } : {}),
                ...(body.toDate ? { lte: parseDateOnly(body.toDate) } : {}),
              },
            }
          : {}),
      }
      const rows = await billRepository.findMany(where)
      ids = rows.map((r) => r.id)
    }

    const failed: { id: string; message: string }[] = []
    let deleted = 0
    for (const id of ids) {
      try {
        await this.remove(id, req)
        deleted += 1
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to delete bill'
        failed.push({ id, message })
      }
    }
    return { deleted, failed }
  }

  async recomputeRemaining(
    billId: string,
    tx: Prisma.TransactionClient,
  ): Promise<BillWithRelations> {
    const bill = await billRepository.findByIdRaw(billId, tx)
    if (!bill) throw new NotFoundError('Bill not found')
    const settled = await billSettlementRepository.settledTotal(billId, tx)
    const remaining = round2(bill.initialDueAmount.toNumber() - settled)
    const status = billStatusFor(bill.initialDueAmount.toNumber(), remaining)
    await billRepository.update(
      billId,
      { remainingAmount: remaining, status },
      tx,
    )
    const updated = await billRepository.findById(billId, tx)
    if (!updated) throw new NotFoundError('Bill not found')
    return updated
  }

  private async assertUniqueBillNumber(billNumber: string, excludeId?: string) {
    const existing = await billRepository.findByBillNumber(billNumber, excludeId)
    if (existing) {
      throw new ConflictError('Bill number already exists', { billNumber })
    }
  }
}

export const billService = new BillService()
