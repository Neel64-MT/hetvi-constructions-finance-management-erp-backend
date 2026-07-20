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
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { mapBankEntry, mapCashEntry } from '../shared/finance/ledgerDto.js'
import { parseDateOnly, round2 } from '../shared/finance/money.js'
import type { CreateTransferBody } from '../validators/transfer.validator.js'
import {
  assertBankDebitAllowed,
  assertCashDebitAllowed,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from './finance/balance.service.js'
import { validateActiveBank } from './finance/financeValidation.service.js'

export class TransferService {
  async bankToCash(body: CreateTransferBody, req: Request) {
    await validateActiveBank(body.bankId)
    const amount = round2(body.amount)
    const title = body.title?.trim() || 'Bank to cash transfer'
    const createdById = req.user?.id

    const result = await prisma.$transaction(async (tx) => {
      await lockBankRow(tx, body.bankId)
      await lockCashSettings(tx)
      await assertBankDebitAllowed(tx, body.bankId, amount)

      const transfer = await financeTransferRepository.create(
        {
          date: parseDateOnly(body.date),
          amount,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          bank: { connect: { id: body.bankId } },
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
      amount,
    })
    return result
  }

  async cashToBank(body: CreateTransferBody, req: Request) {
    await validateActiveBank(body.bankId)
    const amount = round2(body.amount)
    const title = body.title?.trim() || 'Cash to bank transfer'
    const createdById = req.user?.id

    const result = await prisma.$transaction(async (tx) => {
      await lockBankRow(tx, body.bankId)
      await lockCashSettings(tx)
      await assertCashDebitAllowed(tx, amount)

      const transfer = await financeTransferRepository.create(
        {
          date: parseDateOnly(body.date),
          amount,
          reference: body.reference?.trim() || null,
          notes: body.notes?.trim() || null,
          bank: { connect: { id: body.bankId } },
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
      amount,
    })
    return result
  }
}

export const transferService = new TransferService()
