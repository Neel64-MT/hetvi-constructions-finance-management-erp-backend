import type { Request } from 'express'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { loanRepository } from '../repositories/loan.repository.js'
import { loanRepaymentRepository } from '../repositories/loanRepayment.repository.js'
import { bankEntryRepository } from '../repositories/bankEntry.repository.js'
import { cashEntryRepository } from '../repositories/cashEntry.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { mapLoan, mapLoanRepayment } from '../shared/finance/loanDto.js'
import { decimalToNumber, parseDateOnly, round2 } from '../shared/finance/money.js'
import {
  ConflictError,
  NotFoundError,
  ValidationAppError,
} from '../shared/exceptions/AppError.js'
import {
  assertBankDebitAllowed,
  assertCashDebitAllowed,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from './finance/balance.service.js'
import { validateActiveBank } from './finance/financeValidation.service.js'
import { amountsMatchPaid } from './loan/computeLoan.js'
import { loanService } from './loan.service.js'
import type {
  CreateLoanRepaymentBody,
  UpdateLoanRepaymentBody,
} from '../validators/loanRepayment.validator.js'

function repaymentDirection(loanType: 'taken' | 'given'): {
  entryType: 'credit' | 'debit'
  flowType: 'income' | 'expense'
} {
  return loanType === 'taken'
    ? { entryType: 'debit', flowType: 'expense' }
    : { entryType: 'credit', flowType: 'income' }
}

function repaymentLabel(title: string, remarks?: string | null): string {
  const suffix = remarks?.trim() ? ` — ${remarks.trim()}` : ''
  return `[Loan] Repayment — ${title.trim()}${suffix}`
}

function assertLoanAcceptsRepayment(status: string): void {
  if (status === 'cancelled') {
    throw new ConflictError('Cannot add repayments to a cancelled loan')
  }
  if (status === 'closed') {
    throw new ConflictError('Cannot add repayments to a closed loan')
  }
}

export class LoanRepaymentService {
  async list(loanId: string) {
    const loan = await loanRepository.findByIdRaw(loanId)
    if (!loan) throw new NotFoundError('Loan not found')
    const rows = await loanRepaymentRepository.listByLoanId(loanId)
    return rows.map(mapLoanRepayment)
  }

  async create(loanId: string, body: CreateLoanRepaymentBody, req: Request) {
    const loan = await loanRepository.findById(loanId)
    if (!loan) throw new NotFoundError('Loan not found')
    assertLoanAcceptsRepayment(loan.status)

    const paidAmount = round2(body.paidAmount)
    const principalPaid = round2(body.principalPaid)
    const interestPaid = round2(body.interestPaid)

    if (!amountsMatchPaid(paidAmount, principalPaid, interestPaid)) {
      throw new ValidationAppError('Principal paid + interest paid must equal paid amount', {
        paidAmount: 'Mismatch',
      })
    }

    const outstandingPrincipal = decimalToNumber(loan.outstandingPrincipal)
    if (principalPaid > outstandingPrincipal + 0.001) {
      throw new ValidationAppError(
        `Principal paid exceeds outstanding principal ${outstandingPrincipal}`,
        { principalPaid: 'Overpayment' },
      )
    }

    if (body.paymentMode === 'bank') {
      if (!body.bankId) {
        throw new ValidationAppError('Select a bank for bank payment', { bankId: 'Required' })
      }
      await validateActiveBank(body.bankId)
    }

    const createdById = req.user?.id
    const { entryType, flowType } = repaymentDirection(loan.loanType)
    const label = repaymentLabel(loan.title, body.remarks)
    const fromStatus = loan.status

    const result = await prisma.$transaction(async (tx) => {
      let linkedCashEntryId: string | null = null
      let linkedBankEntryId: string | null = null

      if (body.paymentMode === 'cash') {
        await lockCashSettings(tx)
        if (entryType === 'debit') {
          await assertCashDebitAllowed(tx, paidAmount)
        }
        const ce = await cashEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType,
            amount: paidAmount,
            entryClass: 'operating',
            flowType,
            notes: body.remarks?.trim() || null,
            reference: body.referenceNumber?.trim() || null,
            capexOpex: 'other',
            source: 'loan',
            loan: { connect: { id: loanId } },
            agency: loan.agencyId ? { connect: { id: loan.agencyId } } : undefined,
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
          await assertBankDebitAllowed(tx, bankId, paidAmount)
        }
        const be = await bankEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType,
            amount: paidAmount,
            entryClass: 'operating',
            flowType,
            bank: { connect: { id: bankId } },
            notes: body.remarks?.trim() || null,
            reference: body.referenceNumber?.trim() || null,
            capexOpex: 'other',
            source: 'loan',
            loan: { connect: { id: loanId } },
            agency: loan.agencyId ? { connect: { id: loan.agencyId } } : undefined,
            previousBalance: 0,
            balanceAfter: 0,
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
        linkedBankEntryId = be.id
        await recalculateBankSnapshots(tx, bankId)
      }

      const repayment = await loanRepaymentRepository.create(
        {
          loan: { connect: { id: loanId } },
          repaymentDate: parseDateOnly(body.date),
          paidAmount,
          principalPaid,
          interestPaid,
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

      const updatedLoan = await loanService.recomputeFold(loanId, tx)
      return { repayment, updatedLoan }
    })

    await logFinanceAudit(
      req,
      AuditAction.LOANS_REPAYMENT_CREATE,
      'loan_repayment',
      result.repayment.id,
      {
        loanId,
        paidAmount,
        principalPaid,
        interestPaid,
        paymentMode: body.paymentMode,
        fromStatus,
        toStatus: result.updatedLoan.status,
      },
    )
    if (fromStatus !== 'closed' && result.updatedLoan.status === 'closed') {
      await logFinanceAudit(req, AuditAction.LOANS_CLOSED, 'loan', loanId)
    }

    return {
      repayment: mapLoanRepayment(
        (await loanRepaymentRepository.findById(result.repayment.id))!,
      ),
      loan: mapLoan(result.updatedLoan, { includeRepayments: true, includeDerived: true }),
    }
  }

  async update(
    loanId: string,
    repaymentId: string,
    body: UpdateLoanRepaymentBody,
    req: Request,
  ) {
    const loan = await loanRepository.findById(loanId)
    if (!loan) throw new NotFoundError('Loan not found')
    if (loan.status === 'cancelled') {
      throw new ConflictError('Cannot update repayments on a cancelled loan')
    }

    const existing = await loanRepaymentRepository.findByIdRaw(repaymentId)
    if (!existing || existing.loanId !== loanId) {
      throw new NotFoundError('Repayment not found')
    }

    const paidAmount = round2(body.paidAmount)
    const principalPaid = round2(body.principalPaid)
    const interestPaid = round2(body.interestPaid)

    if (!amountsMatchPaid(paidAmount, principalPaid, interestPaid)) {
      throw new ValidationAppError('Principal paid + interest paid must equal paid amount', {
        paidAmount: 'Mismatch',
      })
    }

    // Cap principal against outstanding excluding this repayment
    const outstandingWithoutThis = round2(
      decimalToNumber(loan.outstandingPrincipal) + decimalToNumber(existing.principalPaid),
    )
    if (principalPaid > outstandingWithoutThis + 0.001) {
      throw new ValidationAppError(
        `Principal paid exceeds outstanding principal ${outstandingWithoutThis}`,
        { principalPaid: 'Overpayment' },
      )
    }

    if (body.paymentMode === 'bank') {
      if (!body.bankId) {
        throw new ValidationAppError('Select a bank for bank payment', { bankId: 'Required' })
      }
      await validateActiveBank(body.bankId)
    }

    const createdById = req.user?.id
    const { entryType, flowType } = repaymentDirection(loan.loanType)
    const label = repaymentLabel(loan.title, body.remarks)
    const fromStatus = loan.status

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
        if (entryType === 'debit') {
          await assertCashDebitAllowed(tx, paidAmount)
        }
        const ce = await cashEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType,
            amount: paidAmount,
            entryClass: 'operating',
            flowType,
            notes: body.remarks?.trim() || null,
            reference: body.referenceNumber?.trim() || null,
            capexOpex: 'other',
            source: 'loan',
            loan: { connect: { id: loanId } },
            agency: loan.agencyId ? { connect: { id: loan.agencyId } } : undefined,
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
          await assertBankDebitAllowed(tx, bankId, paidAmount)
        }
        const be = await bankEntryRepository.create(
          {
            date: parseDateOnly(body.date),
            title: label,
            entryType,
            amount: paidAmount,
            entryClass: 'operating',
            flowType,
            bank: { connect: { id: bankId } },
            notes: body.remarks?.trim() || null,
            reference: body.referenceNumber?.trim() || null,
            capexOpex: 'other',
            source: 'loan',
            loan: { connect: { id: loanId } },
            agency: loan.agencyId ? { connect: { id: loan.agencyId } } : undefined,
            previousBalance: 0,
            balanceAfter: 0,
            createdBy: createdById ? { connect: { id: createdById } } : undefined,
          },
          tx,
        )
        linkedBankEntryId = be.id
        bankIdsToRecalc.add(bankId)
      }

      for (const bankId of bankIdsToRecalc) {
        if (body.paymentMode === 'bank' && bankId === body.bankId) continue
        await recalculateBankSnapshots(tx, bankId)
      }

      await loanRepaymentRepository.update(
        repaymentId,
        {
          repaymentDate: parseDateOnly(body.date),
          paidAmount,
          principalPaid,
          interestPaid,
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

      const updatedLoan = await loanService.recomputeFold(loanId, tx)
      return { updatedLoan }
    })

    await logFinanceAudit(
      req,
      AuditAction.LOANS_REPAYMENT_UPDATE,
      'loan_repayment',
      repaymentId,
      {
        loanId,
        paidAmount,
        fromStatus,
        toStatus: result.updatedLoan.status,
      },
    )
    if (fromStatus !== 'closed' && result.updatedLoan.status === 'closed') {
      await logFinanceAudit(req, AuditAction.LOANS_CLOSED, 'loan', loanId)
    }

    return {
      repayment: mapLoanRepayment((await loanRepaymentRepository.findById(repaymentId))!),
      loan: mapLoan(result.updatedLoan, { includeRepayments: true, includeDerived: true }),
    }
  }

  async remove(loanId: string, repaymentId: string, req: Request) {
    const loan = await loanRepository.findById(loanId)
    if (!loan) throw new NotFoundError('Loan not found')
    const existing = await loanRepaymentRepository.findByIdRaw(repaymentId)
    if (!existing || existing.loanId !== loanId) {
      throw new NotFoundError('Repayment not found')
    }

    const fromStatus = loan.status

    const updatedLoan = await prisma.$transaction(async (tx) => {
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

      await loanRepaymentRepository.softDelete(repaymentId, tx)
      return loanService.recomputeFold(loanId, tx)
    })

    await logFinanceAudit(
      req,
      AuditAction.LOANS_REPAYMENT_DELETE,
      'loan_repayment',
      repaymentId,
      {
        loanId,
        fromStatus,
        toStatus: updatedLoan.status,
      },
    )

    return {
      loan: mapLoan(updatedLoan, { includeRepayments: true, includeDerived: true }),
    }
  }
}

export const loanRepaymentService = new LoanRepaymentService()
