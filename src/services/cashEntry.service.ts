import type { Request } from 'express'
import type { Prisma } from '@prisma/client'
import { env } from '../config/env.js'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import {
  cashEntryInclude,
  cashEntryRepository,
} from '../repositories/cashEntry.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { mapCashEntry } from '../shared/finance/ledgerDto.js'
import { parseDateOnly, round2, signedAmount } from '../shared/finance/money.js'
import { cashOperationToEntry, DEFAULT_CAPEX } from '../shared/finance/operations.js'
import { paginatedResult } from '../shared/utils/index.js'
import type {
  BulkDeleteCashEntriesBody,
  CreateCashEntryBody,
  ListCashEntriesQuery,
  UpdateCashEntryBody,
} from '../validators/cashEntry.validator.js'
import {
  assertCashDebitAllowed,
  getCurrentCashBalance,
  lockCashSettings,
  recalculateCashSnapshots,
} from './finance/balance.service.js'
import {
  assertIdempotencyFree,
  assertManualSource,
  validateAgencyDistrict,
  validateCategorySubCategories,
  categoryFieldsForFlow,
  validateSiteRefPair,
} from './finance/financeValidation.service.js'
import { exportLedgerEntriesCsv } from './finance/ledgerExport.js'
import { aggregatePeriodByEntryType } from './finance/periodSummary.js'
import { invalidateDashboardCache } from './common/cache/index.js'
import { attachRefundMetadata } from './finance/refundMetadata.service.js'

function buildCashWhere(query: ListCashEntriesQuery): Prisma.CashEntryWhereInput {
  const search = query.search?.trim()
  let fromDate = query.fromDate
  let toDate = query.toDate
  if (fromDate && toDate && fromDate > toDate) {
    const swap = fromDate
    fromDate = toDate
    toDate = swap
  }
  return {
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.subCategoryId
      ? { entrySubCategories: { some: { subCategoryId: query.subCategoryId } } }
      : {}),
    ...(query.entryClass ? { entryClass: query.entryClass } : {}),
    ...(query.flowType ? { flowType: query.flowType } : {}),
    ...(query.entryType ? { entryType: query.entryType } : {}),
    ...(fromDate || toDate
      ? {
          date: {
            ...(fromDate ? { gte: parseDateOnly(fromDate) } : {}),
            ...(toDate ? { lte: parseDateOnly(toDate) } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: 'insensitive' as const } },
            { reference: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  }
}

function getIdempotencyKey(req: Request): string | undefined {
  const key = req.get('Idempotency-Key')?.trim()
  return key || undefined
}

export type ImportCashEntryInput = {
  operation: 'income' | 'expense'
  date: string
  title: string
  amount: number
  categoryId?: string
  subCategoryIds?: string[]
  siteId?: string
  refSiteId?: string
  vendorId?: string
  paymentByEmployeeId?: string
  reference?: string
  notes?: string
  capexOpex?: 'capex' | 'opex' | 'other'
}

function nestedCashSubCategoriesCreate(subCategoryIds: string[]) {
  const ids = [...new Set(subCategoryIds.filter(Boolean))]
  if (!ids.length) return undefined
  return { create: ids.map((subCategoryId) => ({ subCategory: { connect: { id: subCategoryId } } })) }
}

async function replaceCashEntrySubCategories(
  tx: Prisma.TransactionClient,
  cashEntryId: string,
  subCategoryIds: string[],
): Promise<void> {
  await tx.cashEntrySubCategory.deleteMany({ where: { cashEntryId } })
  const ids = [...new Set(subCategoryIds.filter(Boolean))]
  if (!ids.length) return
  await tx.cashEntrySubCategory.createMany({
    data: ids.map((subCategoryId) => ({ cashEntryId, subCategoryId })),
  })
}

export class CashEntryService {
  /**
   * Create a cash entry from Excel import inside an existing transaction.
   * Caller owns cash lock, debit checks across the batch, and final snapshot recalc.
   */
  async createImported(
    body: ImportCashEntryInput,
    opts: {
      tx: Prisma.TransactionClient
      createdById?: string
      idempotencyKey?: string
    },
  ) {
    const mapped = cashOperationToEntry(body.operation)
    const amount = round2(body.amount)
    const categories = categoryFieldsForFlow(
      mapped.flowType,
      body.categoryId,
      body.subCategoryIds,
    )
    await validateCategorySubCategories(categories.categoryId, categories.subCategoryIds)
    return cashEntryRepository.create(
      {
        date: parseDateOnly(body.date),
        title: body.title.trim(),
        entryType: mapped.entryType,
        amount,
        entryClass: mapped.entryClass,
        flowType: mapped.flowType,
        category: categories.categoryId ? { connect: { id: categories.categoryId } } : undefined,
        entrySubCategories: nestedCashSubCategoriesCreate(categories.subCategoryIds),
        site: body.siteId ? { connect: { id: body.siteId } } : undefined,
        refSite: body.refSiteId ? { connect: { id: body.refSiteId } } : undefined,
        vendor: body.vendorId ? { connect: { id: body.vendorId } } : undefined,
        paymentByEmployee: body.paymentByEmployeeId
          ? { connect: { id: body.paymentByEmployeeId } }
          : undefined,
        reference: body.reference?.trim() || null,
        notes: body.notes?.trim() || null,
        capexOpex: body.capexOpex ?? DEFAULT_CAPEX,
        source: 'import',
        idempotencyKey: opts.idempotencyKey ?? null,
        previousBalance: 0,
        balanceAfter: 0,
        createdBy: opts.createdById ? { connect: { id: opts.createdById } } : undefined,
      },
      opts.tx,
    )
  }

  async list(query: ListCashEntriesQuery) {
    const where = buildCashWhere(query)
    if (query.export === 'csv') {
      const rows = await prisma.cashEntry.findMany({
        where,
        take: 10_000,
        orderBy: { [query.sortBy]: query.sortOrder },
        include: cashEntryInclude,
      })
      return exportLedgerEntriesCsv(rows.map(mapCashEntry), 'cash-entries', 'Cash Entries')
    }
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await cashEntryRepository.list(where, skip, query.limit, orderBy)
    const summaryCurrent = await prisma.$transaction(async (tx) => getCurrentCashBalance(tx))
    const period = await aggregatePeriodByEntryType('cash', {
      ...where,
      deletedAt: null,
    }, { netRefunds: true })
    const items = await attachRefundMetadata('cash', rows, rows.map(mapCashEntry))
    const result = paginatedResult(items, query.page, query.limit, total)
    return {
      ...result,
      summary: {
        currentBalance: round2(summaryCurrent),
        incomeTotal: period.incomeTotal,
        expenseTotal: period.expenseTotal,
        incomeCount: period.incomeCount,
        expenseCount: period.expenseCount,
      },
    }
  }

  async getById(id: string) {
    const row = await cashEntryRepository.findById(id)
    if (!row) throw new NotFoundError('Cash entry not found')
    return mapCashEntry(row)
  }

  async create(body: CreateCashEntryBody, req: Request) {
    const mapped = cashOperationToEntry(body.operation)
    const entryType =
      body.operation === 'adjustment' ? body.entryType! : mapped.entryType
    const categories = categoryFieldsForFlow(mapped.flowType, body.categoryId, body.subCategoryIds)
    await validateCategorySubCategories(categories.categoryId, categories.subCategoryIds)
    await validateSiteRefPair(body.siteId, body.refSiteId)
    const geo = await validateAgencyDistrict(body.agencyId, body.districtId)
    const amount = round2(body.amount)
    const createdById = req.user?.id
    const idempotencyKey = getIdempotencyKey(req)

    const row = await prisma.$transaction(async (tx) => {
      await lockCashSettings(tx)
      await assertIdempotencyFree(tx, 'cash', createdById, idempotencyKey)
      if (entryType === 'debit') {
        await assertCashDebitAllowed(tx, amount)
      }
      const created = await cashEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title: body.title.trim(),
          entryType,
          amount,
          entryClass: mapped.entryClass,
          flowType: mapped.flowType,
          category: categories.categoryId ? { connect: { id: categories.categoryId } } : undefined,
          entrySubCategories: nestedCashSubCategoriesCreate(categories.subCategoryIds),
          agency: geo.agencyId ? { connect: { id: geo.agencyId } } : undefined,
          district: geo.districtId ? { connect: { id: geo.districtId } } : undefined,
          site: body.siteId ? { connect: { id: body.siteId } } : undefined,
          refSite: body.refSiteId ? { connect: { id: body.refSiteId } } : undefined,
          vendor: body.vendorId ? { connect: { id: body.vendorId } } : undefined,
          paymentByEmployee: body.paymentByEmployeeId
            ? { connect: { id: body.paymentByEmployeeId } }
            : undefined,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          capexOpex: body.capexOpex ?? DEFAULT_CAPEX,
          source: 'manual',
          refundApply: body.refundApply ?? false,
          attachmentKey: body.attachmentKey?.trim() || null,
          idempotencyKey: idempotencyKey ?? null,
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )
      await recalculateCashSnapshots(tx)
      return tx.cashEntry.findUniqueOrThrow({
        where: { id: created.id },
        include: cashEntryInclude,
      })
    })

    await logFinanceAudit(req, AuditAction.FINANCE_CREATE, 'cash_entry', row.id, {
      operation: body.operation,
      amount,
    })
    void invalidateDashboardCache()
    return mapCashEntry(row)
  }

  async update(id: string, body: UpdateCashEntryBody, req: Request) {
    const current = await cashEntryRepository.findByIdRaw(id)
    if (!current) throw new NotFoundError('Cash entry not found')
    await assertManualSource(current.source)

    const operation = body.operation ?? this.inferOperation(current)
    const mapped = cashOperationToEntry(operation)
    const entryType =
      operation === 'adjustment'
        ? (body.entryType ?? current.entryType)
        : mapped.entryType
    const existingSubs = await prisma.cashEntrySubCategory.findMany({
      where: { cashEntryId: id },
      select: { subCategoryId: true },
    })
    const existingSubIds = existingSubs.map((s) => s.subCategoryId)
    const categories = categoryFieldsForFlow(
      mapped.flowType,
      body.categoryId !== undefined ? body.categoryId : current.categoryId,
      body.subCategoryIds !== undefined ? body.subCategoryIds ?? [] : existingSubIds,
    )
    await validateCategorySubCategories(categories.categoryId, categories.subCategoryIds)
    await validateSiteRefPair(
      body.siteId !== undefined ? body.siteId : current.siteId,
      body.refSiteId !== undefined ? body.refSiteId : current.refSiteId,
    )
    const geo = await validateAgencyDistrict(
      body.agencyId !== undefined ? body.agencyId : current.agencyId,
      body.districtId !== undefined ? body.districtId : current.districtId,
    )
    const amount = body.amount !== undefined ? round2(body.amount) : current.amount.toNumber()
    if (body.amount !== undefined) {
      const refunds = await prisma.cashEntry.aggregate({
        where: { refundOfEntryId: id, deletedAt: null, source: 'refund' },
        _sum: { amount: true },
      })
      const refundedTotal = refunds._sum.amount?.toNumber() ?? 0
      if (amount + 0.0001 < refundedTotal) {
        throw new ConflictError('Expense amount cannot be less than its refunded total', {
          refundedTotal: round2(refundedTotal),
          amount,
        })
      }
    }

    const shouldReplaceSubs =
      mapped.flowType === 'income' ||
      body.subCategoryIds !== undefined ||
      body.categoryId === null

    const row = await prisma.$transaction(async (tx) => {
      await lockCashSettings(tx)
      if (entryType === 'debit' && env.ENFORCE_BALANCE_CHECK) {
        let balance = await getCurrentCashBalance(tx)
        balance = round2(balance - signedAmount(current.entryType, current.amount.toNumber()))
        if (amount > balance + 0.0001) {
          throw new ConflictError('Insufficient cash balance', { balance, debitAmount: amount })
        }
      }
      await cashEntryRepository.update(
        id,
        {
          ...(body.date !== undefined ? { date: parseDateOnly(body.date) } : {}),
          ...(body.title !== undefined ? { title: body.title.trim() } : {}),
          entryType,
          entryClass: mapped.entryClass,
          flowType: mapped.flowType,
          amount,
          category: categories.categoryId
            ? { connect: { id: categories.categoryId } }
            : mapped.flowType === 'income'
              ? { disconnect: true }
              : body.categoryId === null
                ? { disconnect: true }
                : undefined,
          agency: geo.agencyId ? { connect: { id: geo.agencyId } } : { disconnect: true },
          district: geo.districtId ? { connect: { id: geo.districtId } } : { disconnect: true },
          site: body.siteId ? { connect: { id: body.siteId } } : body.siteId === null ? { disconnect: true } : undefined,
          refSite: body.refSiteId
            ? { connect: { id: body.refSiteId } }
            : body.refSiteId === null
              ? { disconnect: true }
              : undefined,
          vendor: body.vendorId ? { connect: { id: body.vendorId } } : body.vendorId === null ? { disconnect: true } : undefined,
          paymentByEmployee: body.paymentByEmployeeId
            ? { connect: { id: body.paymentByEmployeeId } }
            : body.paymentByEmployeeId === null
              ? { disconnect: true }
              : undefined,
          ...(body.reference !== undefined ? { reference: body.reference?.trim() || null } : {}),
          ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
          ...(body.capexOpex !== undefined ? { capexOpex: body.capexOpex } : {}),
          ...(body.refundApply !== undefined ? { refundApply: body.refundApply } : {}),
          ...(body.attachmentKey !== undefined
            ? { attachmentKey: body.attachmentKey?.trim() || null }
            : {}),
        },
        tx,
      )
      if (shouldReplaceSubs) {
        await replaceCashEntrySubCategories(tx, id, categories.subCategoryIds)
      }
      await recalculateCashSnapshots(tx)
      return tx.cashEntry.findUniqueOrThrow({ where: { id }, include: cashEntryInclude })
    })

    await logFinanceAudit(req, AuditAction.FINANCE_UPDATE, 'cash_entry', id)
    void invalidateDashboardCache()
    return mapCashEntry(row)
  }

  async remove(id: string, req: Request) {
    const current = await cashEntryRepository.findByIdRaw(id)
    if (!current) throw new NotFoundError('Cash entry not found')
    await assertManualSource(current.source)

    await prisma.$transaction(async (tx) => {
      await lockCashSettings(tx)
      await cashEntryRepository.softDelete(id, tx)
      await recalculateCashSnapshots(tx)
    })

    await logFinanceAudit(req, AuditAction.FINANCE_DELETE, 'cash_entry', id)
    void invalidateDashboardCache()
  }

  async removeMany(body: BulkDeleteCashEntriesBody, req: Request) {
    const ids = [...new Set(body.ids)]
    const failed: { id: string; message: string }[] = []
    let deleted = 0
    for (const id of ids) {
      try {
        await this.remove(id, req)
        deleted += 1
      } catch (err) {
        failed.push({ id, message: err instanceof Error ? err.message : 'Failed to delete entry' })
      }
    }
    return { deleted, failed }
  }

  private inferOperation(row: {
    entryClass: string
    flowType: string | null
    entryType: string
  }): 'income' | 'expense' | 'adjustment' {
    if (row.entryClass === 'operating' && row.flowType === 'income') return 'income'
    if (row.entryClass === 'operating' && row.flowType === 'expense') return 'expense'
    return 'adjustment'
  }
}

export const cashEntryService = new CashEntryService()
