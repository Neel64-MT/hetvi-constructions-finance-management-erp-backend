import type { Request } from 'express'
import type { Prisma } from '@prisma/client'
import { env } from '../config/env.js'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import {
  bankEntryInclude,
  bankEntryRepository,
} from '../repositories/bankEntry.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { NotFoundError, ConflictError, ValidationAppError } from '../shared/exceptions/AppError.js'
import { mapBankEntry } from '../shared/finance/ledgerDto.js'
import { buildBankEntryOrderBy } from '../shared/finance/ledgerOrderBy.js'
import { parseDateOnly, round2, signedAmount } from '../shared/finance/money.js'
import { bankOperationToEntry, DEFAULT_CAPEX } from '../shared/finance/operations.js'
import { paginatedResult } from '../shared/utils/index.js'
import type {
  BulkDeleteBankEntriesBody,
  CreateBankEntryBody,
  ListBankEntriesQuery,
  UpdateBankEntryBody,
} from '../validators/bankEntry.validator.js'
import {
  assertBankDebitAllowed,
  lockBankRow,
  getCurrentBankBalance,
  recalculateBankSnapshots,
} from './finance/balance.service.js'
import {
  assertIdempotencyFree,
  assertManualSource,
  validateActiveBank,
  validateAgencyDistrict,
  validateCategorySubCategories,
  categoryFieldsForFlow,
  validateSiteRefPair,
} from './finance/financeValidation.service.js'
import { exportLedgerEntriesCsv } from './finance/ledgerExport.js'
import { aggregatePeriodByEntryType } from './finance/periodSummary.js'
import { invalidateDashboardCache } from './common/cache/index.js'
import { attachRefundMetadata } from './finance/refundMetadata.service.js'
import { softDeleteSecondaryBillsForEntries, syncSecondaryBillFromEntry } from './bill/secondaryBill.js'

function buildBankWhere(query: ListBankEntriesQuery): Prisma.BankEntryWhereInput {
  const search = query.search?.trim()
  let fromDate = query.fromDate
  let toDate = query.toDate
  if (fromDate && toDate && fromDate > toDate) {
    const swap = fromDate
    fromDate = toDate
    toDate = swap
  }
  return {
    ...(query.bankId ? { bankId: query.bankId } : {}),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.subCategoryId
      ? { entrySubCategories: { some: { subCategoryId: query.subCategoryId } } }
      : {}),
    ...(query.agencyId ? { agencyId: query.agencyId } : {}),
    ...(query.districtId ? { districtId: query.districtId } : {}),
    ...(query.siteId ? { siteId: query.siteId } : {}),
    ...(query.refSiteId ? { refSiteId: query.refSiteId } : {}),
    ...(query.vendorId ? { vendorId: query.vendorId } : {}),
    ...(query.entryClass ? { entryClass: query.entryClass } : {}),
    ...(query.capexOpex ? { capexOpex: query.capexOpex } : {}),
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

export type ImportBankEntryInput = {
  operation: 'income' | 'expense'
  date: string
  title: string
  amount: number
  bankId: string
  vendorId?: string
  agencyId?: string
  districtId?: string
  siteId?: string
  refSiteId?: string
  categoryId?: string
  subCategoryIds?: string[]
  reference?: string
  notes?: string
  capexOpex?: 'capex' | 'opex' | 'other'
  isHtc?: boolean
}

function nestedSubCategoriesCreate(subCategoryIds: string[]) {
  const ids = [...new Set(subCategoryIds.filter(Boolean))]
  if (!ids.length) return undefined
  return { create: ids.map((subCategoryId) => ({ subCategory: { connect: { id: subCategoryId } } })) }
}

async function replaceBankEntrySubCategories(
  tx: Prisma.TransactionClient,
  bankEntryId: string,
  subCategoryIds: string[],
): Promise<void> {
  await tx.bankEntrySubCategory.deleteMany({ where: { bankEntryId } })
  const ids = [...new Set(subCategoryIds.filter(Boolean))]
  if (!ids.length) return
  await tx.bankEntrySubCategory.createMany({
    data: ids.map((subCategoryId) => ({ bankEntryId, subCategoryId })),
  })
}

export class BankEntryService {
  /**
   * Create a bank entry from Excel import inside an existing transaction.
   * Caller owns bank lock, debit checks across the batch, and final snapshot recalc.
   */
  async createImported(
    body: ImportBankEntryInput,
    opts: {
      tx: Prisma.TransactionClient
      createdById?: string
      idempotencyKey?: string
    },
  ) {
    const mapped = bankOperationToEntry(body.operation)
    const amount = round2(body.amount)
    const subCategoryIds = [...new Set((body.subCategoryIds ?? []).filter(Boolean))]
    if (mapped.flowType === 'expense') {
      // Particular → category; Details-T → sub categories. Blank/- on both is allowed.
      // Category-only is allowed when Details-T was empty. Subs require category.
      if (subCategoryIds.length > 0 && !body.categoryId) {
        throw new ValidationAppError('Expense Category is required when Sub Category is set', {
          categoryId: 'Required',
        })
      }
      await validateCategorySubCategories(body.categoryId, subCategoryIds)
    }
    if (body.siteId || body.refSiteId) {
      await validateSiteRefPair(body.siteId, body.refSiteId)
    }
    return bankEntryRepository.create(
      {
        date: parseDateOnly(body.date),
        title: body.title.trim(),
        entryType: mapped.entryType,
        amount,
        entryClass: mapped.entryClass,
        flowType: mapped.flowType,
        bank: { connect: { id: body.bankId } },
        vendor: body.vendorId ? { connect: { id: body.vendorId } } : undefined,
        agency: body.agencyId ? { connect: { id: body.agencyId } } : undefined,
        district: body.districtId ? { connect: { id: body.districtId } } : undefined,
        site: body.siteId ? { connect: { id: body.siteId } } : undefined,
        refSite: body.refSiteId ? { connect: { id: body.refSiteId } } : undefined,
        category: body.categoryId ? { connect: { id: body.categoryId } } : undefined,
        entrySubCategories: nestedSubCategoriesCreate(subCategoryIds),
        reference: body.reference?.trim() || null,
        notes: body.notes?.trim() || null,
        capexOpex: body.capexOpex ?? DEFAULT_CAPEX,
        isHtc: body.isHtc ?? false,
        source: 'import',
        idempotencyKey: opts.idempotencyKey ?? null,
        previousBalance: 0,
        balanceAfter: 0,
        createdBy: opts.createdById ? { connect: { id: opts.createdById } } : undefined,
      },
      opts.tx,
    )
  }

  async list(query: ListBankEntriesQuery) {
    const where = buildBankWhere(query)
    if (query.export === 'csv') {
      const rows = await prisma.bankEntry.findMany({
        where,
        take: 10_000,
        orderBy: buildBankEntryOrderBy(query.sortBy, query.sortOrder),
        include: bankEntryInclude,
      })
      return exportLedgerEntriesCsv(rows.map(mapBankEntry), 'bank-entries', 'Bank Entries')
    }
    const skip = (query.page - 1) * query.limit
    const orderBy = buildBankEntryOrderBy(query.sortBy, query.sortOrder)
    const [rows, total] = await bankEntryRepository.list(where, skip, query.limit, orderBy)
    let summaryCurrent: number | undefined
    if (query.bankId) {
      summaryCurrent = await prisma.$transaction(async (tx) => getCurrentBankBalance(tx, query.bankId!))
    }
    const period = await aggregatePeriodByEntryType('bank', {
      ...where,
      deletedAt: null,
    }, { netRefunds: true })
    const items = await attachRefundMetadata('bank', rows, rows.map(mapBankEntry))
    const result = paginatedResult(items, query.page, query.limit, total)
    return {
      ...result,
      summary: {
        currentBalance: summaryCurrent != null ? round2(summaryCurrent) : undefined,
        incomeTotal: period.incomeTotal,
        expenseTotal: period.expenseTotal,
        incomeCount: period.incomeCount,
        expenseCount: period.expenseCount,
      },
    }
  }

  async getById(id: string) {
    const row = await bankEntryRepository.findById(id)
    if (!row) throw new NotFoundError('Bank entry not found')
    return mapBankEntry(row)
  }

  async create(body: CreateBankEntryBody, req: Request) {
    const mapped = bankOperationToEntry(body.operation)
    await validateActiveBank(body.bankId)
    const categories = categoryFieldsForFlow(mapped.flowType, body.categoryId, body.subCategoryIds)
    await validateCategorySubCategories(categories.categoryId, categories.subCategoryIds)
    await validateSiteRefPair(body.siteId, body.refSiteId)
    const geo = await validateAgencyDistrict(body.agencyId, body.districtId)
    const amount = round2(body.amount)
    const createdById = req.user?.id
    const idempotencyKey = getIdempotencyKey(req)

    const row = await prisma.$transaction(async (tx) => {
      await lockBankRow(tx, body.bankId)
      await assertIdempotencyFree(tx, 'bank', createdById, idempotencyKey)
      if (mapped.entryType === 'debit') {
        await assertBankDebitAllowed(tx, body.bankId, amount)
      }
      const created = await bankEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title: body.title.trim(),
          entryType: mapped.entryType,
          amount,
          entryClass: mapped.entryClass,
          flowType: mapped.flowType,
          bank: { connect: { id: body.bankId } },
          category: categories.categoryId ? { connect: { id: categories.categoryId } } : undefined,
          entrySubCategories: nestedSubCategoriesCreate(categories.subCategoryIds),
          agency: geo.agencyId ? { connect: { id: geo.agencyId } } : undefined,
          district: geo.districtId ? { connect: { id: geo.districtId } } : undefined,
          vendor: body.vendorId ? { connect: { id: body.vendorId } } : undefined,
          site: body.siteId ? { connect: { id: body.siteId } } : undefined,
          refSite: body.refSiteId ? { connect: { id: body.refSiteId } } : undefined,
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
      await recalculateBankSnapshots(tx, body.bankId)
      return tx.bankEntry.findUniqueOrThrow({
        where: { id: created.id },
        include: bankEntryInclude,
      })
    })

    await logFinanceAudit(req, AuditAction.FINANCE_CREATE, 'bank_entry', row.id, {
      operation: body.operation,
      bankId: body.bankId,
      amount,
    })
    void invalidateDashboardCache()
    return mapBankEntry(row)
  }

  async update(id: string, body: UpdateBankEntryBody, req: Request) {
    const current = await bankEntryRepository.findByIdRaw(id)
    if (!current) throw new NotFoundError('Bank entry not found')
    await assertManualSource(current.source)

    const operation = body.operation ?? this.inferOperation(current)
    const mapped = bankOperationToEntry(operation)
    const bankId = body.bankId ?? current.bankId
    await validateActiveBank(bankId)
    const existingSubs = await prisma.bankEntrySubCategory.findMany({
      where: { bankEntryId: id },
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
      const refunds = await prisma.bankEntry.aggregate({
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
      await lockBankRow(tx, bankId)
      if (mapped.entryType === 'debit' && env.ENFORCE_BALANCE_CHECK) {
        let balance = await getCurrentBankBalance(tx, bankId)
        balance = round2(
          balance - signedAmount(current.entryType, current.amount.toNumber()),
        )
        const bank = await tx.bank.findFirst({ where: { id: bankId, deletedAt: null } })
        const ccLimit = bank?.ccLimit != null ? bank.ccLimit.toNumber() : 0
        if (amount > balance + ccLimit + 0.0001) {
          throw new ConflictError('Insufficient bank balance', { balance, ccLimit, debitAmount: amount })
        }
      }
      await bankEntryRepository.update(
        id,
        {
          ...(body.date !== undefined ? { date: parseDateOnly(body.date) } : {}),
          ...(body.title !== undefined ? { title: body.title.trim() } : {}),
          entryType: mapped.entryType,
          entryClass: mapped.entryClass,
          flowType: mapped.flowType,
          amount,
          ...(body.bankId !== undefined ? { bank: { connect: { id: bankId } } } : {}),
          category: categories.categoryId
            ? { connect: { id: categories.categoryId } }
            : mapped.flowType === 'income'
              ? { disconnect: true }
              : body.categoryId === null
                ? { disconnect: true }
                : undefined,
          agency: geo.agencyId ? { connect: { id: geo.agencyId } } : { disconnect: true },
          district: geo.districtId ? { connect: { id: geo.districtId } } : { disconnect: true },
          ...(body.vendorId !== undefined
            ? body.vendorId
              ? { vendor: { connect: { id: body.vendorId } } }
              : { vendor: { disconnect: true } }
            : {}),
          ...(body.siteId !== undefined
            ? body.siteId
              ? { site: { connect: { id: body.siteId } } }
              : { site: { disconnect: true } }
            : {}),
          ...(body.refSiteId !== undefined
            ? body.refSiteId
              ? { refSite: { connect: { id: body.refSiteId } } }
              : { refSite: { disconnect: true } }
            : {}),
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
        await replaceBankEntrySubCategories(tx, id, categories.subCategoryIds)
      }
      await syncSecondaryBillFromEntry(tx, id, {
        amount: body.amount !== undefined ? amount : undefined,
        date: body.date !== undefined ? parseDateOnly(body.date) : undefined,
      })
      await recalculateBankSnapshots(tx, bankId)
      if (body.bankId && body.bankId !== current.bankId) {
        await recalculateBankSnapshots(tx, current.bankId)
      }
      return tx.bankEntry.findUniqueOrThrow({ where: { id }, include: bankEntryInclude })
    })

    await logFinanceAudit(req, AuditAction.FINANCE_UPDATE, 'bank_entry', id)
    void invalidateDashboardCache()
    return mapBankEntry(row)
  }

  async remove(id: string, req: Request) {
    const current = await bankEntryRepository.findByIdRaw(id)
    if (!current) throw new NotFoundError('Bank entry not found')
    await assertManualSource(current.source)

    await prisma.$transaction(async (tx) => {
      await lockBankRow(tx, current.bankId)
      await bankEntryRepository.softDelete(id, tx)
      await softDeleteSecondaryBillsForEntries(tx, [id], { onSettled: 'block' })
      await recalculateBankSnapshots(tx, current.bankId)
    })

    await logFinanceAudit(req, AuditAction.FINANCE_DELETE, 'bank_entry', id)
    void invalidateDashboardCache()
  }

  async removeMany(body: BulkDeleteBankEntriesBody, req: Request) {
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
  }): 'deposit' | 'withdrawal' | 'income' | 'expense' {
    if (row.entryClass === 'operating' && row.flowType === 'income') return 'income'
    if (row.entryClass === 'operating' && row.flowType === 'expense') return 'expense'
    if (row.entryType === 'credit') return 'deposit'
    return 'withdrawal'
  }
}

export const bankEntryService = new BankEntryService()
