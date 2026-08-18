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
import { financeTransferRepository } from '../repositories/financeTransfer.repository.js'
import {
  partnerEntryRepository,
} from '../repositories/partnerEntry.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { NotFoundError, ConflictError } from '../shared/exceptions/AppError.js'
import { mapBankEntry, mapCashEntry } from '../shared/finance/ledgerDto.js'
import { parseDateOnly, round2, formatDateOnly } from '../shared/finance/money.js'
import type { TransferDetailDto } from '../shared/finance/transferDto.js'
import type {
  CreateBankToBankBody,
  CreateBankToPartnerBody,
  CreatePartnerToCashBody,
  CreateTransferBody,
  UpdateTransferBody,
} from '../validators/transfer.validator.js'
import { invalidateDashboardCache } from './common/cache/index.js'
import {
  assertBankDebitAllowed,
  assertCashDebitAllowed,
  assertPartnerDebitAllowed,
  lockBankRow,
  lockBankRowsInOrder,
  lockCashSettings,
  lockPartnerRow,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
  recalculatePartnerSnapshots,
} from './finance/balance.service.js'
import {
  validateActiveBank,
  validateActivePartner,
  validateActiveVendor,
} from './finance/financeValidation.service.js'

export class TransferService {
  async bankToCash(body: CreateTransferBody, req: Request) {
    await validateActiveBank(body.bankId)
    if (body.vendorId) await validateActiveVendor(body.vendorId)
    const amount = round2(body.amount)
    const title = body.title?.trim() || 'Bank to cash transfer'
    const createdById = req.user?.id

    const result = await prisma.$transaction(async (tx) => {
      await lockBankRow(tx, body.bankId)
      await lockCashSettings(tx)
      await assertBankDebitAllowed(tx, body.bankId, amount)

      const transfer = await financeTransferRepository.create(
        {
          kind: 'bank_to_cash',
          date: parseDateOnly(body.date),
          amount,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          bank: { connect: { id: body.bankId } },
          vendor: body.vendorId ? { connect: { id: body.vendorId } } : undefined,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      const bankEntry = await bankEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: 'debit',
          amount,
          entryClass: 'transfer',
          flowType: null,
          bank: { connect: { id: body.bankId } },
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          source: 'transfer',
          transfer: { connect: { id: transfer.id } },
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      const cashEntry = await cashEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: 'credit',
          amount,
          entryClass: 'transfer',
          flowType: null,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          source: 'transfer',
          transfer: { connect: { id: transfer.id } },
          linkedBank: { connect: { id: bankEntry.id } },
          vendor: body.vendorId ? { connect: { id: body.vendorId } } : undefined,
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      await bankEntryRepository.update(
        bankEntry.id,
        { linkedCash: { connect: { id: cashEntry.id } } },
        tx,
      )

      await recalculateBankSnapshots(tx, body.bankId)
      await recalculateCashSnapshots(tx)

      const bankRow = await tx.bankEntry.findUniqueOrThrow({
        where: { id: bankEntry.id },
        include: bankEntryInclude,
      })
      const cashRow = await tx.cashEntry.findUniqueOrThrow({
        where: { id: cashEntry.id },
        include: cashEntryInclude,
      })

      return { transferId: transfer.id, bankEntry: mapBankEntry(bankRow), cashEntry: mapCashEntry(cashRow) }
    })

    await logFinanceAudit(req, AuditAction.FINANCE_TRANSFER, 'finance_transfer', result.transferId, {
      direction: 'bank_to_cash',
      bankId: body.bankId,
      vendorId: body.vendorId ?? null,
      amount,
    })
    void invalidateDashboardCache()
    return result
  }

  async cashToBank(body: CreateTransferBody, req: Request) {
    await validateActiveBank(body.bankId)
    if (body.vendorId) await validateActiveVendor(body.vendorId)
    const amount = round2(body.amount)
    const title = body.title?.trim() || 'Cash to bank transfer'
    const createdById = req.user?.id

    const result = await prisma.$transaction(async (tx) => {
      await lockBankRow(tx, body.bankId)
      await lockCashSettings(tx)
      await assertCashDebitAllowed(tx, amount)

      const transfer = await financeTransferRepository.create(
        {
          kind: 'cash_to_bank',
          date: parseDateOnly(body.date),
          amount,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          bank: { connect: { id: body.bankId } },
          vendor: body.vendorId ? { connect: { id: body.vendorId } } : undefined,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      const cashEntry = await cashEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: 'debit',
          amount,
          entryClass: 'transfer',
          flowType: null,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          source: 'transfer',
          transfer: { connect: { id: transfer.id } },
          vendor: body.vendorId ? { connect: { id: body.vendorId } } : undefined,
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      const bankEntry = await bankEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: 'credit',
          amount,
          entryClass: 'transfer',
          flowType: null,
          bank: { connect: { id: body.bankId } },
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          source: 'transfer',
          transfer: { connect: { id: transfer.id } },
          linkedCash: { connect: { id: cashEntry.id } },
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      await cashEntryRepository.update(
        cashEntry.id,
        { linkedBank: { connect: { id: bankEntry.id } } },
        tx,
      )

      await recalculateBankSnapshots(tx, body.bankId)
      await recalculateCashSnapshots(tx)

      const bankRow = await tx.bankEntry.findUniqueOrThrow({
        where: { id: bankEntry.id },
        include: bankEntryInclude,
      })
      const cashRow = await tx.cashEntry.findUniqueOrThrow({
        where: { id: cashEntry.id },
        include: cashEntryInclude,
      })

      return { transferId: transfer.id, bankEntry: mapBankEntry(bankRow), cashEntry: mapCashEntry(cashRow) }
    })

    await logFinanceAudit(req, AuditAction.FINANCE_TRANSFER, 'finance_transfer', result.transferId, {
      direction: 'cash_to_bank',
      bankId: body.bankId,
      vendorId: body.vendorId ?? null,
      amount,
    })
    void invalidateDashboardCache()
    return result
  }

  async bankToBank(body: CreateBankToBankBody, req: Request) {
    await validateActiveBank(body.fromBankId)
    await validateActiveBank(body.toBankId)
    const amount = round2(body.amount)
    const title = body.title?.trim() || 'Bank to bank transfer'
    const createdById = req.user?.id

    const result = await prisma.$transaction(async (tx) => {
      await lockBankRowsInOrder(tx, body.fromBankId, body.toBankId)
      await assertBankDebitAllowed(tx, body.fromBankId, amount)

      const transfer = await financeTransferRepository.create(
        {
          kind: 'bank_to_bank',
          date: parseDateOnly(body.date),
          amount,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          bank: { connect: { id: body.fromBankId } },
          toBank: { connect: { id: body.toBankId } },
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      await bankEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: 'debit',
          amount,
          entryClass: 'transfer',
          flowType: null,
          bank: { connect: { id: body.fromBankId } },
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          source: 'transfer',
          transfer: { connect: { id: transfer.id } },
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      await bankEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: 'credit',
          amount,
          entryClass: 'transfer',
          flowType: null,
          bank: { connect: { id: body.toBankId } },
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          source: 'transfer',
          transfer: { connect: { id: transfer.id } },
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      await recalculateBankSnapshots(tx, body.fromBankId)
      await recalculateBankSnapshots(tx, body.toBankId)

      return { transferId: transfer.id }
    })

    await logFinanceAudit(req, AuditAction.FINANCE_TRANSFER_BANK_TO_BANK, 'finance_transfer', result.transferId, {
      fromBankId: body.fromBankId,
      toBankId: body.toBankId,
      amount,
    })
    void invalidateDashboardCache()
    return result
  }

  async bankToPartner(body: CreateBankToPartnerBody, req: Request) {
    await validateActiveBank(body.bankId)
    await validateActivePartner(body.partnerId)
    const amount = round2(body.amount)
    const title = body.title?.trim() || 'Bank to partner transfer'
    const createdById = req.user?.id

    const result = await prisma.$transaction(async (tx) => {
      await lockBankRow(tx, body.bankId)
      await lockPartnerRow(tx, body.partnerId)
      await assertBankDebitAllowed(tx, body.bankId, amount)

      const transfer = await financeTransferRepository.create(
        {
          kind: 'bank_to_partner',
          date: parseDateOnly(body.date),
          amount,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          bank: { connect: { id: body.bankId } },
          partner: { connect: { id: body.partnerId } },
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      const bankEntry = await bankEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: 'debit',
          amount,
          entryClass: 'transfer',
          flowType: null,
          bank: { connect: { id: body.bankId } },
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          source: 'transfer',
          transfer: { connect: { id: transfer.id } },
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      await partnerEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: 'credit',
          amount,
          partner: { connect: { id: body.partnerId } },
          transfer: { connect: { id: transfer.id } },
          linkedBankEntry: { connect: { id: bankEntry.id } },
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      await recalculateBankSnapshots(tx, body.bankId)
      await recalculatePartnerSnapshots(tx, body.partnerId)

      return { transferId: transfer.id }
    })

    await logFinanceAudit(
      req,
      AuditAction.FINANCE_TRANSFER_BANK_TO_PARTNER,
      'finance_transfer',
      result.transferId,
      { bankId: body.bankId, partnerId: body.partnerId, amount },
    )
    void invalidateDashboardCache()
    return result
  }

  async partnerToCash(body: CreatePartnerToCashBody, req: Request) {
    await validateActivePartner(body.partnerId)
    const amount = round2(body.amount)
    const title = body.title?.trim() || 'Partner to cash transfer'
    const createdById = req.user?.id

    const result = await prisma.$transaction(async (tx) => {
      const parentTransfer = await tx.financeTransfer.findUnique({
        where: { id: body.parentTransferId },
      })
      if (!parentTransfer || parentTransfer.kind !== 'bank_to_partner') {
        throw new NotFoundError('Parent bank-to-partner transfer not found')
      }
      if (parentTransfer.partnerId !== body.partnerId) {
        throw new ConflictError('Partner does not match parent transfer')
      }

      await lockPartnerRow(tx, body.partnerId)
      await lockCashSettings(tx)
      await assertPartnerDebitAllowed(tx, body.partnerId, amount)

      const transfer = await financeTransferRepository.create(
        {
          kind: 'partner_to_cash',
          date: parseDateOnly(body.date),
          amount,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          bank: { connect: { id: parentTransfer.bankId } },
          partner: { connect: { id: body.partnerId } },
          parentTransfer: { connect: { id: body.parentTransferId } },
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      const partnerEntry = await partnerEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: 'debit',
          amount,
          partner: { connect: { id: body.partnerId } },
          transfer: { connect: { id: transfer.id } },
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      const cashEntry = await cashEntryRepository.create(
        {
          date: parseDateOnly(body.date),
          title,
          entryType: 'credit',
          amount,
          entryClass: 'transfer',
          flowType: null,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          source: 'transfer',
          transfer: { connect: { id: transfer.id } },
          previousBalance: 0,
          balanceAfter: 0,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      await tx.partnerEntry.update({
        where: { id: partnerEntry.id },
        data: { linkedCashEntry: { connect: { id: cashEntry.id } } },
      })

      await recalculatePartnerSnapshots(tx, body.partnerId)
      await recalculateCashSnapshots(tx)

      return { transferId: transfer.id, cashEntry: mapCashEntry(
        await tx.cashEntry.findUniqueOrThrow({ where: { id: cashEntry.id }, include: cashEntryInclude }),
      ) }
    })

    await logFinanceAudit(
      req,
      AuditAction.FINANCE_TRANSFER_PARTNER_TO_CASH,
      'finance_transfer',
      result.transferId,
      { partnerId: body.partnerId, parentTransferId: body.parentTransferId, amount },
    )
    void invalidateDashboardCache()
    return result
  }

  async update(id: string, body: UpdateTransferBody, req: Request): Promise<TransferDetailDto> {
    if (body.vendorId) await validateActiveVendor(body.vendorId)
    const amount = round2(body.amount)
    const title = body.title.trim()

    const audit = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM finance_transfers WHERE id = ${id}::uuid FOR UPDATE`
      const transfer = await tx.financeTransfer.findFirst({
        where: { id, deletedAt: null },
        include: {
          bankEntries: { where: { deletedAt: null }, select: { id: true } },
          cashEntries: { where: { deletedAt: null }, select: { id: true } },
          partnerEntries: { where: { deletedAt: null }, select: { id: true } },
        },
      })
      if (!transfer) throw new NotFoundError('Transfer not found')
      const supportsVendor =
        transfer.kind === 'bank_to_cash' || transfer.kind === 'cash_to_bank'
      if (!supportsVendor && body.vendorId) {
        throw new ConflictError('Party is only available for Bank to Cash and Cash to Bank transfers')
      }

      const activeChildren = await tx.financeTransfer.findMany({
        where: { parentTransferId: id, deletedAt: null },
        select: { id: true, amount: true },
      })

      const oldAmount = transfer.amount.toNumber()
      const delta = round2(amount - oldAmount)

      if (
        activeChildren.length > 0 &&
        transfer.kind === 'bank_to_partner' &&
        (amount !== oldAmount || formatDateOnly(transfer.date) !== body.date)
      ) {
        throw new ConflictError(
          'Amount and date cannot be changed while linked partner-to-cash transfers exist. Delete the child transfers first or update only title, reference, and notes.',
        )
      }

      switch (transfer.kind) {
        case 'bank_to_cash':
          await lockBankRow(tx, transfer.bankId)
          await lockCashSettings(tx)
          if (delta > 0) await assertBankDebitAllowed(tx, transfer.bankId, delta)
          if (delta < 0) await assertCashDebitAllowed(tx, -delta)
          break
        case 'cash_to_bank':
          await lockBankRow(tx, transfer.bankId)
          await lockCashSettings(tx)
          if (delta > 0) await assertCashDebitAllowed(tx, delta)
          if (delta < 0) await assertBankDebitAllowed(tx, transfer.bankId, -delta)
          break
        case 'bank_to_bank':
          if (!transfer.toBankId) throw new ConflictError('Destination bank is missing')
          await lockBankRowsInOrder(tx, transfer.bankId, transfer.toBankId)
          if (delta > 0) await assertBankDebitAllowed(tx, transfer.bankId, delta)
          if (delta < 0) await assertBankDebitAllowed(tx, transfer.toBankId, -delta)
          break
        case 'bank_to_partner':
          if (!transfer.partnerId) throw new ConflictError('Partner is missing')
          await lockBankRow(tx, transfer.bankId)
          await lockPartnerRow(tx, transfer.partnerId)
          if (delta > 0) await assertBankDebitAllowed(tx, transfer.bankId, delta)
          if (delta < 0) await assertPartnerDebitAllowed(tx, transfer.partnerId, -delta)
          break
        case 'partner_to_cash':
          if (!transfer.partnerId) throw new ConflictError('Partner is missing')
          await lockPartnerRow(tx, transfer.partnerId)
          await lockCashSettings(tx)
          if (delta > 0) await assertPartnerDebitAllowed(tx, transfer.partnerId, delta)
          if (delta < 0) await assertCashDebitAllowed(tx, -delta)
          break
      }

      const date = parseDateOnly(body.date)
      const reference = body.reference?.trim() || null
      const notes = body.notes?.trim() || null
      await tx.financeTransfer.update({
        where: { id },
        data: {
          date,
          amount,
          reference,
          notes,
          ...(supportsVendor && body.vendorId !== undefined
            ? { vendorId: body.vendorId }
            : {}),
        },
      })
      await tx.bankEntry.updateMany({
        where: { transferId: id, deletedAt: null },
        data: { date, amount, title, reference, notes },
      })
      await tx.cashEntry.updateMany({
        where: { transferId: id, deletedAt: null },
        data: {
          date,
          amount,
          title,
          reference,
          notes,
          ...(supportsVendor && body.vendorId !== undefined
            ? { vendorId: body.vendorId }
            : {}),
        },
      })
      await tx.partnerEntry.updateMany({
        where: { transferId: id, deletedAt: null },
        data: { date, amount, title },
      })

      await recalculateBankSnapshots(tx, transfer.bankId)
      if (transfer.toBankId) await recalculateBankSnapshots(tx, transfer.toBankId)
      if (transfer.cashEntries.length > 0) await recalculateCashSnapshots(tx)
      if (transfer.partnerId && transfer.partnerEntries.length > 0) {
        await recalculatePartnerSnapshots(tx, transfer.partnerId)
      }

      return {
        kind: transfer.kind,
        oldAmount,
        newAmount: amount,
        bankId: transfer.bankId,
        toBankId: transfer.toBankId,
        partnerId: transfer.partnerId,
        vendorId: supportsVendor ? (body.vendorId ?? transfer.vendorId) : null,
      }
    })

    await logFinanceAudit(req, AuditAction.FINANCE_UPDATE, 'finance_transfer', id, audit)
    void invalidateDashboardCache()
    return this.getById(id)
  }

  async remove(id: string, req: Request): Promise<void> {
    const audit = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM finance_transfers WHERE id = ${id}::uuid FOR UPDATE`
      const transfer = await tx.financeTransfer.findFirst({
        where: { id, deletedAt: null },
        include: {
          childTransfers: { where: { deletedAt: null }, select: { id: true } },
          bankEntries: { where: { deletedAt: null }, select: { id: true } },
          cashEntries: { where: { deletedAt: null }, select: { id: true } },
          partnerEntries: { where: { deletedAt: null }, select: { id: true } },
        },
      })
      if (!transfer) throw new NotFoundError('Transfer not found')
      if (transfer.childTransfers.length > 0) {
        throw new ConflictError('Delete the linked partner-to-cash transfer before deleting its parent transfer')
      }

      const amount = transfer.amount.toNumber()
      switch (transfer.kind) {
        case 'bank_to_cash':
          await lockBankRow(tx, transfer.bankId)
          await lockCashSettings(tx)
          await assertCashDebitAllowed(tx, amount)
          break
        case 'cash_to_bank':
          await lockBankRow(tx, transfer.bankId)
          await lockCashSettings(tx)
          await assertBankDebitAllowed(tx, transfer.bankId, amount)
          break
        case 'bank_to_bank':
          if (!transfer.toBankId) throw new ConflictError('Destination bank is missing')
          await lockBankRowsInOrder(tx, transfer.bankId, transfer.toBankId)
          await assertBankDebitAllowed(tx, transfer.toBankId, amount)
          break
        case 'bank_to_partner':
          if (!transfer.partnerId) throw new ConflictError('Partner is missing')
          await lockBankRow(tx, transfer.bankId)
          await lockPartnerRow(tx, transfer.partnerId)
          await assertPartnerDebitAllowed(tx, transfer.partnerId, amount)
          break
        case 'partner_to_cash':
          if (!transfer.partnerId) throw new ConflictError('Partner is missing')
          await lockPartnerRow(tx, transfer.partnerId)
          await lockCashSettings(tx)
          await assertCashDebitAllowed(tx, amount)
          break
      }

      const deletedAt = new Date()
      await tx.bankEntry.updateMany({
        where: { transferId: id, deletedAt: null },
        data: { deletedAt },
      })
      await tx.cashEntry.updateMany({
        where: { transferId: id, deletedAt: null },
        data: { deletedAt },
      })
      await tx.partnerEntry.updateMany({
        where: { transferId: id, deletedAt: null },
        data: { deletedAt },
      })
      await financeTransferRepository.softDelete(id, tx)

      await recalculateBankSnapshots(tx, transfer.bankId)
      if (transfer.toBankId) await recalculateBankSnapshots(tx, transfer.toBankId)
      if (transfer.cashEntries.length > 0) await recalculateCashSnapshots(tx)
      if (transfer.partnerId && transfer.partnerEntries.length > 0) {
        await recalculatePartnerSnapshots(tx, transfer.partnerId)
      }

      return {
        kind: transfer.kind,
        amount,
        bankId: transfer.bankId,
        toBankId: transfer.toBankId,
        partnerId: transfer.partnerId,
      }
    })

    await logFinanceAudit(req, AuditAction.FINANCE_DELETE, 'finance_transfer', id, audit)
    void invalidateDashboardCache()
  }

  async getById(id: string): Promise<TransferDetailDto> {
    const transfer = await financeTransferRepository.findByIdWithLegs(id)
    if (!transfer) throw new NotFoundError('Transfer not found')
    return transfer
  }

  async listOpenBankToPartner(partnerId: string) {
    await validateActivePartner(partnerId)
    return financeTransferRepository.listOpenBankToPartner(partnerId)
  }
}

export const transferService = new TransferService()
