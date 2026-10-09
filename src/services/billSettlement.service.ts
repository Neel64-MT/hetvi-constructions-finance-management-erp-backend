import type { Request } from 'express'
import type { BillDirection } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { billRepository } from '../repositories/bill.repository.js'
import { billSettlementRepository } from '../repositories/billSettlement.repository.js'
import { bankEntryRepository } from '../repositories/bankEntry.repository.js'
import { cashEntryRepository } from '../repositories/cashEntry.repository.js'
import { categoryRepository } from '../repositories/category.repository.js'
import { subCategoryRepository } from '../repositories/subCategory.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { mapBill, mapSettlement } from '../shared/finance/billDto.js'
import { formatDateOnly, parseDateOnly, round2 } from '../shared/finance/money.js'
import { ConflictError, NotFoundError, ValidationAppError } from '../shared/exceptions/AppError.js'
import {
  assertBankDebitAllowed,
  assertCashDebitAllowed,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from './finance/balance.service.js'
import { validateActiveBank } from './finance/financeValidation.service.js'
import { billService } from './bill.service.js'
import type {
  CreateSettlementBody,
  UpdateSettlementBody,
} from '../validators/billSettlement.validator.js'

async function defaultBillSettlementCategory(direction: BillDirection): Promise<{
  categoryId: string | null
  subCategoryId: string | null
}> {
  if (direction === 'inward') {
    const cat =
      (await categoryRepository.findByNameInsensitive('Income')) ??
      (await categoryRepository.findByNameInsensitive('income'))
    if (!cat) return { categoryId: null, subCategoryId: null }
    const sub =
      (await subCategoryRepository.findByCategoryAndName(cat.id, 'Work Income')) ??
      null
    return { categoryId: cat.id, subCategoryId: sub?.id ?? null }
  }

  const cat =
    (await categoryRepository.findByNameInsensitive('Work')) ??
    (await categoryRepository.findByNameInsensitive('work'))
  if (!cat) return { categoryId: null, subCategoryId: null }
  const [subs] = await subCategoryRepository.list({ categoryId: cat.id }, 0, 50, {
    name: 'asc',
  })
  const sub = subs.find((s) => /laying/i.test(s.name)) ?? subs[0] ?? null
  return { categoryId: cat.id, subCategoryId: sub?.id ?? null }
}

/**
 * Editing or deleting a settlement replaces its linked register entry, which would
 * orphan any refund recorded against it — so block it until refunds are removed.
 */
async function assertNoRefunds(settlement: {
  linkedBankEntryId: string | null
  linkedCashEntryId: string | null
}): Promise<void> {
  const [bankRefund, cashRefund] = await Promise.all([
    settlement.linkedBankEntryId
      ? prisma.bankEntry.findFirst({
          where: { refundOfEntryId: settlement.linkedBankEntryId, deletedAt: null },
          select: { id: true },
        })
      : null,
    settlement.linkedCashEntryId
      ? prisma.cashEntry.findFirst({
          where: { refundOfEntryId: settlement.linkedCashEntryId, deletedAt: null },
          select: { id: true },
        })
      : null,
  ])
  if (bankRefund || cashRefund) {
    throw new ConflictError('Delete the refunds recorded against this settlement first')
  }
}

export class BillSettlementService {
  async list(billId: string) {
    const bill = await billRepository.findByIdRaw(billId)
    if (!bill) throw new NotFoundError('Bill not found')
    const rows = await billSettlementRepository.listByBillId(billId)
    return rows.map(mapSettlement)
  }

  async create(billId: string, body: CreateSettlementBody, req: Request) {
    const bill = await billRepository.findById(billId)
    if (!bill) throw new NotFoundError('Bill not found')

    const amount = round2(body.amount)
    if (amount > bill.remainingAmount.toNumber() + 0.001) {
      throw new ValidationAppError(`Amount exceeds remaining ${bill.remainingAmount.toNumber()}`, {
        amount: 'Exceeds remaining',
      })
    }
    if (body.mode === 'bank') {
      if (!body.bankId) throw new ValidationAppError('Select a bank for bank settlement', { bankId: 'Required' })
      await validateActiveBank(body.bankId)
    }

    const fromStatus = bill.status
    const createdById = req.user?.id
    const { categoryId, subCategoryId } = await defaultBillSettlementCategory(bill.direction)
    const entryType = bill.direction === 'inward' ? 'credit' : 'debit'
    const flowType = bill.direction === 'inward' ? 'income' : 'expense'
    const label = `Bill ${bill.reference || formatDateOnly(bill.date)} — ${body.title || 'settlement'}`

    const result = await prisma.$transaction(async (tx) => {
      let linkedCashEntryId: string | null = null
      let linkedBankEntryId: string | null = null

      if (body.mode === 'cash') {
        await lockCashSettings(tx)
        if (entryType === 'debit') {
          await assertCashDebitAllowed(tx, amount)
        }
        const ce = await cashEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType,
            amount,
            entryClass: 'operating',
            flowType,
            category: categoryId ? { connect: { id: categoryId } } : undefined,
            entrySubCategories: subCategoryId
              ? { create: [{ subCategory: { connect: { id: subCategoryId } } }] }
              : undefined,
            agency: bill.agencyId ? { connect: { id: bill.agencyId } } : undefined,
            district: bill.districtId ? { connect: { id: bill.districtId } } : undefined,
            notes: body.notes?.trim() || null,
            capexOpex: 'other',
            source: 'bill',
            bill: { connect: { id: bill.id } },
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
        if (entryType === 'debit') {
          await assertBankDebitAllowed(tx, bankId, amount)
        }
        const be = await bankEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType,
            amount,
            entryClass: 'operating',
            flowType,
            bank: { connect: { id: bankId } },
            category: categoryId ? { connect: { id: categoryId } } : undefined,
            entrySubCategories: subCategoryId
              ? { create: [{ subCategory: { connect: { id: subCategoryId } } }] }
              : undefined,
            agency: bill.agencyId ? { connect: { id: bill.agencyId } } : undefined,
            district: bill.districtId ? { connect: { id: bill.districtId } } : undefined,
            notes: body.notes?.trim() || null,
            capexOpex: 'other',
            source: 'bill',
            bill: { connect: { id: bill.id } },
            previousBalance: 0,
            balanceAfter: 0,
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
        linkedBankEntryId = be.id
        await recalculateBankSnapshots(tx, bankId)
      }

      const settlement = await billSettlementRepository.create(
        {
          bill: { connect: { id: billId } },
          date: parseDateOnly(body.date),
          title: body.title ?? '',
          amount,
          mode: body.mode,
          bank: body.bankId ? { connect: { id: body.bankId } } : undefined,
          notes: body.notes?.trim() || null,
          linkedCashEntry: linkedCashEntryId
            ? { connect: { id: linkedCashEntryId } }
            : undefined,
          linkedBankEntry: linkedBankEntryId
            ? { connect: { id: linkedBankEntryId } }
            : undefined,
        },
        tx,
      )

      const updatedBill = await billService.recomputeRemaining(billId, tx)
      return { settlement, updatedBill }
    })

    await logFinanceAudit(req, AuditAction.BILLS_SETTLEMENT_CREATE, 'bill_settlement', result.settlement.id, {
      billId,
      amount,
      mode: body.mode,
      fromStatus,
      toStatus: result.updatedBill.status,
    })

    return {
      settlement: mapSettlement(
        (await billSettlementRepository.findById(result.settlement.id))!,
      ),
      bill: mapBill(result.updatedBill),
    }
  }

  async update(
    billId: string,
    settlementId: string,
    body: UpdateSettlementBody,
    req: Request,
  ) {
    const bill = await billRepository.findById(billId)
    if (!bill) throw new NotFoundError('Bill not found')
    const settlement = await billSettlementRepository.findByIdRaw(settlementId)
    if (!settlement || settlement.billId !== billId) {
      throw new NotFoundError('Settlement not found')
    }
    await assertNoRefunds(settlement)

    const amount = round2(body.amount)
    const maxAllowed = round2(bill.remainingAmount.toNumber() + settlement.amount.toNumber())
    if (amount > maxAllowed + 0.001) {
      throw new ValidationAppError(`Amount exceeds available ${maxAllowed}`, {
        amount: 'Exceeds available',
      })
    }
    if (body.mode === 'bank') {
      if (!body.bankId) {
        throw new ValidationAppError('Select a bank for bank settlement', { bankId: 'Required' })
      }
      await validateActiveBank(body.bankId)
    }

    const fromStatus = bill.status
    const createdById = req.user?.id
    const { categoryId, subCategoryId } = await defaultBillSettlementCategory(bill.direction)
    const entryType = bill.direction === 'inward' ? 'credit' : 'debit'
    const flowType = bill.direction === 'inward' ? 'income' : 'expense'
    const label = `Bill ${bill.reference || formatDateOnly(bill.date)} — ${body.title || 'settlement'}`

    const result = await prisma.$transaction(async (tx) => {
      const banksToRecalc = new Set<string>()
      let needCashRecalc = false

      if (settlement.linkedBankEntryId) {
        const old = await tx.bankEntry.findFirst({
          where: { id: settlement.linkedBankEntryId, deletedAt: null },
        })
        if (old) {
          await lockBankRow(tx, old.bankId)
          await bankEntryRepository.softDelete(old.id, tx)
          banksToRecalc.add(old.bankId)
        }
      }
      if (settlement.linkedCashEntryId) {
        const old = await tx.cashEntry.findFirst({
          where: { id: settlement.linkedCashEntryId, deletedAt: null },
        })
        if (old) {
          await lockCashSettings(tx)
          await cashEntryRepository.softDelete(old.id, tx)
          needCashRecalc = true
        }
      }

      let linkedCashEntryId: string | null = null
      let linkedBankEntryId: string | null = null

      if (body.mode === 'cash') {
        await lockCashSettings(tx)
        if (entryType === 'debit') {
          await assertCashDebitAllowed(tx, amount)
        }
        const ce = await cashEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType,
            amount,
            entryClass: 'operating',
            flowType,
            category: categoryId ? { connect: { id: categoryId } } : undefined,
            entrySubCategories: subCategoryId
              ? { create: [{ subCategory: { connect: { id: subCategoryId } } }] }
              : undefined,
            agency: bill.agencyId ? { connect: { id: bill.agencyId } } : undefined,
            district: bill.districtId ? { connect: { id: bill.districtId } } : undefined,
            notes: body.notes?.trim() || null,
            capexOpex: 'other',
            source: 'bill',
            bill: { connect: { id: bill.id } },
            previousBalance: 0,
            balanceAfter: 0,
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
        linkedCashEntryId = ce.id
        needCashRecalc = true
      } else {
        const bankId = body.bankId!
        await lockBankRow(tx, bankId)
        if (entryType === 'debit') {
          await assertBankDebitAllowed(tx, bankId, amount)
        }
        const be = await bankEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType,
            amount,
            entryClass: 'operating',
            flowType,
            bank: { connect: { id: bankId } },
            category: categoryId ? { connect: { id: categoryId } } : undefined,
            entrySubCategories: subCategoryId
              ? { create: [{ subCategory: { connect: { id: subCategoryId } } }] }
              : undefined,
            agency: bill.agencyId ? { connect: { id: bill.agencyId } } : undefined,
            district: bill.districtId ? { connect: { id: bill.districtId } } : undefined,
            notes: body.notes?.trim() || null,
            capexOpex: 'other',
            source: 'bill',
            bill: { connect: { id: bill.id } },
            previousBalance: 0,
            balanceAfter: 0,
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
        linkedBankEntryId = be.id
        banksToRecalc.add(bankId)
      }

      await billSettlementRepository.update(
        settlementId,
        {
          date: parseDateOnly(body.date),
          title: body.title ?? '',
          amount,
          mode: body.mode,
          bank: body.bankId ? { connect: { id: body.bankId } } : { disconnect: true },
          notes: body.notes?.trim() || null,
          linkedCashEntry: linkedCashEntryId
            ? { connect: { id: linkedCashEntryId } }
            : { disconnect: true },
          linkedBankEntry: linkedBankEntryId
            ? { connect: { id: linkedBankEntryId } }
            : { disconnect: true },
        },
        tx,
      )

      for (const bankId of banksToRecalc) {
        await recalculateBankSnapshots(tx, bankId)
      }
      if (needCashRecalc) {
        await recalculateCashSnapshots(tx)
      }

      const updatedBill = await billService.recomputeRemaining(billId, tx)
      return { updatedBill }
    })

    await logFinanceAudit(req, AuditAction.BILLS_SETTLEMENT_UPDATE, 'bill_settlement', settlementId, {
      billId,
      amount,
      mode: body.mode,
      fromStatus,
      toStatus: result.updatedBill.status,
    })

    return {
      settlement: mapSettlement((await billSettlementRepository.findById(settlementId))!),
      bill: mapBill(result.updatedBill),
    }
  }

  async remove(billId: string, settlementId: string, req: Request) {
    const bill = await billRepository.findById(billId)
    if (!bill) throw new NotFoundError('Bill not found')
    const settlement = await billSettlementRepository.findByIdRaw(settlementId)
    if (!settlement || settlement.billId !== billId) {
      throw new NotFoundError('Settlement not found')
    }
    await assertNoRefunds(settlement)

    const fromStatus = bill.status

    const updatedBill = await prisma.$transaction(async (tx) => {
      if (settlement.linkedBankEntryId) {
        const entry = await tx.bankEntry.findFirst({
          where: { id: settlement.linkedBankEntryId, deletedAt: null },
        })
        if (entry) {
          await lockBankRow(tx, entry.bankId)
          await bankEntryRepository.softDelete(entry.id, tx)
          await recalculateBankSnapshots(tx, entry.bankId)
        }
      }
      if (settlement.linkedCashEntryId) {
        const entry = await tx.cashEntry.findFirst({
          where: { id: settlement.linkedCashEntryId, deletedAt: null },
        })
        if (entry) {
          await lockCashSettings(tx)
          await cashEntryRepository.softDelete(entry.id, tx)
          await recalculateCashSnapshots(tx)
        }
      }

      await billSettlementRepository.softDelete(settlementId, tx)
      return billService.recomputeRemaining(billId, tx)
    })

    await logFinanceAudit(req, AuditAction.BILLS_SETTLEMENT_DELETE, 'bill_settlement', settlementId, {
      billId,
      fromStatus,
      toStatus: updatedBill.status,
    })

    return mapBill(updatedBill)
  }
}

export const billSettlementService = new BillSettlementService()
