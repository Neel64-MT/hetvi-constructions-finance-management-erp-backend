import type { Request } from 'express'
import type { Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { loanRepository } from '../repositories/loan.repository.js'
import { loanRepaymentRepository } from '../repositories/loanRepayment.repository.js'
import { bankEntryRepository } from '../repositories/bankEntry.repository.js'
import { cashEntryRepository } from '../repositories/cashEntry.repository.js'
import { agencyRepository } from '../repositories/agency.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { mapLoan } from '../shared/finance/loanDto.js'
import { decimalToNumber, parseDateOnly, round2 } from '../shared/finance/money.js'
import {
  ConflictError,
  NotFoundError,
  ValidationAppError,
} from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import { validateActiveBank } from './finance/financeValidation.service.js'
import {
  assertBankDebitAllowed,
  assertCashDebitAllowed,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from './finance/balance.service.js'
import { foldRepayments } from './loan/computeLoan.js'
import type {
  CreateLoanBody,
  ListLoansQuery,
  UpdateLoanBody,
} from '../validators/loan.validator.js'
import type { LoanWithRelations } from '../repositories/loan.repository.js'

type LoanListWhere = Parameters<typeof loanRepository.list>[0]

type CashCreate = Parameters<typeof cashEntryRepository.create>[0]
type BankCreate = Parameters<typeof bankEntryRepository.create>[0]

function buildWhere(query: ListLoansQuery): LoanListWhere {
  const search = query.search?.trim()
  return {
    ...(query.loanType ? { loanType: query.loanType } : {}),
    ...(query.partyType ? { partyType: query.partyType } : {}),
    ...(query.agencyId ? { agencyId: query.agencyId } : {}),
    ...(query.vendorId ? { vendorId: query.vendorId } : {}),
    ...(query.lenderBankId ? { lenderBankId: query.lenderBankId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.fromDate || query.toDate
      ? {
          loanDate: {
            ...(query.fromDate ? { gte: parseDateOnly(query.fromDate) } : {}),
            ...(query.toDate ? { lte: parseDateOnly(query.toDate) } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: 'insensitive' as const } },
            { notes: { contains: search, mode: 'insensitive' as const } },
            { referenceNumber: { contains: search, mode: 'insensitive' as const } },
            { agency: { name: { contains: search, mode: 'insensitive' as const } } },
            { vendor: { name: { contains: search, mode: 'insensitive' as const } } },
            { lenderBank: { name: { contains: search, mode: 'insensitive' as const } } },
          ],
        }
      : {}),
  }
}

async function assertActiveVendor(vendorId: string): Promise<void> {
  const vendor = await prisma.vendor.findFirst({
    where: { id: vendorId, deletedAt: null, status: 'active' },
  })
  if (!vendor) throw new NotFoundError('Vendor not found')
}

async function assertActiveAgency(agencyId: string): Promise<void> {
  const agency = await agencyRepository.findById(agencyId)
  if (!agency) throw new NotFoundError('Party (agency) not found')
  if (agency.status !== 'active') {
    throw new ValidationAppError('Party must be active', { agencyId: 'Inactive' })
  }
}

async function assertUniqueReference(
  referenceNumber: string | null | undefined,
  excludeId?: string,
): Promise<void> {
  const ref = referenceNumber?.trim()
  if (!ref) return
  const existing = await loanRepository.findByReferenceNumber(ref, excludeId)
  if (existing) {
    throw new ConflictError('Duplicate loan reference number', { referenceNumber: ref })
  }
}

function resolveCounterparty(body: {
  partyType: 'bank' | 'individual' | 'company'
  lenderBankId?: string | null
  agencyId?: string | null
  vendorId?: string | null
}): { lenderBankId: string | null; agencyId: string | null; vendorId: string | null } {
  if (body.partyType === 'bank') {
    return { lenderBankId: body.lenderBankId ?? null, agencyId: null, vendorId: null }
  }
  if (body.partyType === 'individual') {
    return { lenderBankId: null, agencyId: null, vendorId: body.vendorId ?? null }
  }
  return { lenderBankId: null, agencyId: body.agencyId ?? null, vendorId: null }
}

async function assertCounterparty(
  partyType: 'bank' | 'individual' | 'company',
  resolved: ReturnType<typeof resolveCounterparty>,
): Promise<void> {
  if (partyType === 'bank') {
    if (!resolved.lenderBankId) {
      throw new ValidationAppError('Select a lender bank', { lenderBankId: 'Required' })
    }
    await validateActiveBank(resolved.lenderBankId)
    return
  }
  if (partyType === 'individual') {
    if (!resolved.vendorId) {
      throw new ValidationAppError('Select a vendor', { vendorId: 'Required' })
    }
    await assertActiveVendor(resolved.vendorId)
    return
  }
  if (!resolved.agencyId) {
    throw new ValidationAppError('Select a party (agency)', { agencyId: 'Required' })
  }
  await assertActiveAgency(resolved.agencyId)
}

function disbursementDirection(loanType: 'taken' | 'given'): {
  entryType: 'credit' | 'debit'
  flowType: 'income' | 'expense'
} {
  return loanType === 'taken'
    ? { entryType: 'credit', flowType: 'income' }
    : { entryType: 'debit', flowType: 'expense' }
}

function disbursementLabel(title: string, loanType: 'taken' | 'given'): string {
  const prefix = loanType === 'taken' ? 'Loan taken — ' : 'Loan given — '
  return `${prefix}${title.trim()}`
}

export class LoanService {
  async list(query: ListLoansQuery) {
    const where = buildWhere(query)
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await loanRepository.list(where, skip, query.limit, orderBy)
    return paginatedResult(
      rows.map((r: Omit<LoanWithRelations, 'repayments'>) =>
        mapLoan(r, { includeRepayments: false }),
      ),
      query.page,
      query.limit,
      total,
    )
  }

  async getById(id: string) {
    const row = await loanRepository.findById(id)
    if (!row) throw new NotFoundError('Loan not found')
    return mapLoan(row, { includeRepayments: true, includeDerived: true })
  }

  async create(body: CreateLoanBody, req: Request) {
    const partyType = body.partyType
    const resolved = resolveCounterparty(body)
    await assertCounterparty(partyType, resolved)
    const { lenderBankId, agencyId, vendorId } = resolved

    const fundingMode = body.fundingMode
    const fundingBankId = fundingMode === 'bank' ? body.fundingBankId ?? null : null
    if (fundingMode === 'bank') {
      if (!fundingBankId) {
        throw new ValidationAppError('Select a funding bank', { fundingBankId: 'Required' })
      }
      await validateActiveBank(fundingBankId)
    }

    await assertUniqueReference(body.referenceNumber)
    if (body.interestType === 'compound') {
      // Storable; accrual blocked later when computing interest
    }

    const principal = round2(body.principalAmount)
    const interestRate = round2(body.interestRate ?? 0)
    const createdById = req.user?.id
    const { entryType, flowType } = disbursementDirection(body.loanType)
    const label = disbursementLabel(body.title, body.loanType)
    const notes = [body.notes, body.referenceNumber ? `Ref: ${body.referenceNumber}` : '']
      .filter(Boolean)
      .join(' — ')

    const row = await prisma.$transaction(async (tx) => {
      const loan = await loanRepository.create(
        {
          loanType: body.loanType,
          partyType,
          lenderBank: lenderBankId ? { connect: { id: lenderBankId } } : undefined,
          agency: agencyId ? { connect: { id: agencyId } } : undefined,
          vendor: vendorId ? { connect: { id: vendorId } } : undefined,
          title: body.title.trim(),
          principalAmount: principal,
          interestType: body.interestType ?? 'none',
          interestRate,
          loanDate: parseDateOnly(body.loanDate),
          dueDate: body.dueDate ? parseDateOnly(body.dueDate) : null,
          emiFrequency: body.emiFrequency ?? 'none',
          status: 'active',
          referenceNumber: body.referenceNumber?.trim() || null,
          notes: body.notes?.trim() || null,
          fundingMode,
          fundingBank: fundingBankId ? { connect: { id: fundingBankId } } : undefined,
          totalPrincipalPaid: 0,
          totalInterestPaid: 0,
          outstandingPrincipal: principal,
          outstandingInterest: 0,
          totalOutstanding: principal,
          createdBy: createdById ? { connect: { id: createdById } } : undefined,
        },
        tx,
      )

      let linkedCashEntryId: string | null = null
      let linkedBankEntryId: string | null = null

      if (fundingMode === 'cash') {
        await lockCashSettings(tx)
        if (entryType === 'debit') {
          await assertCashDebitAllowed(tx, principal)
        }
        const ce = await cashEntryRepository.create(
          {
            date: parseDateOnly(body.loanDate),
            title: label,
            entryType,
            amount: principal,
            entryClass: 'operating',
            flowType,
            notes: notes || null,
            reference: body.referenceNumber?.trim() || null,
            capexOpex: 'other',
            source: 'loan',
            loanId: loan.id,
            agencyId: agencyId ?? null,
            vendorId: vendorId ?? null,
            previousBalance: 0,
            balanceAfter: 0,
            createdById: createdById ?? null,
          } as unknown as CashCreate,
          tx,
        )
        linkedCashEntryId = ce.id
        await recalculateCashSnapshots(tx)
      } else {
        const bankId = fundingBankId!
        await lockBankRow(tx, bankId)
        if (entryType === 'debit') {
          await assertBankDebitAllowed(tx, bankId, principal)
        }
        const be = await bankEntryRepository.create(
          {
            date: parseDateOnly(body.loanDate),
            title: label,
            entryType,
            amount: principal,
            entryClass: 'operating',
            flowType,
            bankId,
            notes: notes || null,
            reference: body.referenceNumber?.trim() || null,
            capexOpex: 'other',
            source: 'loan',
            loanId: loan.id,
            agencyId: agencyId ?? null,
            vendorId: vendorId ?? null,
            previousBalance: 0,
            balanceAfter: 0,
            createdById: createdById ?? null,
          } as unknown as BankCreate,
          tx,
        )
        linkedBankEntryId = be.id
        await recalculateBankSnapshots(tx, bankId)
      }

      await loanRepository.update(
        loan.id,
        {
          linkedCashEntry: linkedCashEntryId
            ? { connect: { id: linkedCashEntryId } }
            : undefined,
          linkedBankEntry: linkedBankEntryId
            ? { connect: { id: linkedBankEntryId } }
            : undefined,
        },
        tx,
      )

      return loan
    })

    await logFinanceAudit(req, AuditAction.LOANS_CREATE, 'loan', row.id, {
      loanType: body.loanType,
      principalAmount: principal,
    })

    const full = await loanRepository.findById(row.id)
    return mapLoan(full!, { includeRepayments: true, includeDerived: true })
  }

  async update(id: string, body: UpdateLoanBody, req: Request) {
    const current = await loanRepository.findById(id)
    if (!current) throw new NotFoundError('Loan not found')

    const repaymentCount = current.repayments?.length ?? 0
    const structuralKeys: (keyof UpdateLoanBody)[] = [
      'loanType',
      'partyType',
      'lenderBankId',
      'agencyId',
      'vendorId',
      'principalAmount',
      'loanDate',
      'fundingMode',
      'fundingBankId',
      'interestType',
      'interestRate',
    ]
    const wantsStructural = structuralKeys.some((k) => body[k] !== undefined)
    if (wantsStructural && repaymentCount > 0) {
      throw new ConflictError('Cannot change loan structure after repayments exist')
    }

    if (body.status === 'cancelled') {
      if (repaymentCount > 0) {
        throw new ConflictError('Cannot cancel a loan that has repayments')
      }
    }
    if (body.status === 'closed') {
      const outstanding = decimalToNumber(current.totalOutstanding)
      if (outstanding > 0.001) {
        throw new ValidationAppError('Cannot close loan with outstanding balance', {
          status: 'Outstanding remains',
        })
      }
    }

    const partyType = body.partyType ?? current.partyType
    const resolved = resolveCounterparty({
      partyType,
      lenderBankId:
        body.lenderBankId !== undefined ? body.lenderBankId : current.lenderBankId,
      agencyId: body.agencyId !== undefined ? body.agencyId : current.agencyId,
      vendorId: body.vendorId !== undefined ? body.vendorId : current.vendorId,
    })

    await assertCounterparty(partyType, resolved)

    const fundingMode = body.fundingMode ?? current.fundingMode
    let fundingBankId =
      body.fundingBankId !== undefined
        ? body.fundingBankId
        : fundingMode === 'bank'
          ? current.fundingBankId
          : null
    if (fundingMode === 'cash') fundingBankId = null
    if (fundingMode === 'bank') {
      if (!fundingBankId) {
        throw new ValidationAppError('Select a funding bank', { fundingBankId: 'Required' })
      }
      await validateActiveBank(fundingBankId)
    }

    if (body.referenceNumber !== undefined) {
      await assertUniqueReference(body.referenceNumber, id)
    }

    const principal = round2(
      body.principalAmount ?? decimalToNumber(current.principalAmount),
    )
    const loanType = body.loanType ?? current.loanType
    const loanDate =
      body.loanDate !== undefined ? parseDateOnly(body.loanDate) : current.loanDate
    const dueDate =
      body.dueDate !== undefined
        ? body.dueDate
          ? parseDateOnly(body.dueDate)
          : null
        : current.dueDate
    if (dueDate && loanDate && dueDate < loanDate) {
      throw new ValidationAppError('Due date must be on or after loan date', {
        dueDate: 'Invalid',
      })
    }

    const title = (body.title ?? current.title).trim()
    const interestType = body.interestType ?? current.interestType
    const interestRate = round2(
      body.interestRate ?? decimalToNumber(current.interestRate),
    )
    const fromStatus = current.status
    const createdById = req.user?.id
    const rebuildDisbursement = wantsStructural || repaymentCount === 0

    await prisma.$transaction(async (tx) => {
      if (rebuildDisbursement && wantsStructural) {
        const bankIdsToRecalc = new Set<string>()
        if (current.linkedBankEntryId) {
          const entry = await tx.bankEntry.findFirst({
            where: { id: current.linkedBankEntryId, deletedAt: null },
          })
          if (entry) {
            await lockBankRow(tx, entry.bankId)
            await bankEntryRepository.softDelete(entry.id, tx)
            bankIdsToRecalc.add(entry.bankId)
          }
        }
        if (current.linkedCashEntryId) {
          const entry = await tx.cashEntry.findFirst({
            where: { id: current.linkedCashEntryId, deletedAt: null },
          })
          if (entry) {
            await lockCashSettings(tx)
            await cashEntryRepository.softDelete(entry.id, tx)
          }
        }

        const { entryType, flowType } = disbursementDirection(loanType)
        const label = disbursementLabel(title, loanType)
        const notes = [
          body.notes !== undefined ? body.notes : current.notes,
          (body.referenceNumber !== undefined
            ? body.referenceNumber
            : current.referenceNumber)
            ? `Ref: ${body.referenceNumber !== undefined ? body.referenceNumber : current.referenceNumber}`
            : '',
        ]
          .filter(Boolean)
          .join(' — ')

        let linkedCashEntryId: string | null = null
        let linkedBankEntryId: string | null = null

        if (fundingMode === 'cash') {
          await lockCashSettings(tx)
          if (entryType === 'debit') {
            await assertCashDebitAllowed(tx, principal)
          }
          const ce = await cashEntryRepository.create(
            {
              date: loanDate,
              title: label,
              entryType,
              amount: principal,
              entryClass: 'operating',
              flowType,
              notes: notes || null,
              reference:
                (body.referenceNumber !== undefined
                  ? body.referenceNumber?.trim() || null
                  : current.referenceNumber) ?? null,
              capexOpex: 'other',
              source: 'loan',
              loanId: id,
              agencyId: resolved.agencyId ?? null,
              vendorId: resolved.vendorId ?? null,
              previousBalance: 0,
              balanceAfter: 0,
              createdById: createdById ?? null,
            } as unknown as CashCreate,
            tx,
          )
          linkedCashEntryId = ce.id
          await recalculateCashSnapshots(tx)
        } else {
          const bankId = fundingBankId!
          await lockBankRow(tx, bankId)
          if (entryType === 'debit') {
            await assertBankDebitAllowed(tx, bankId, principal)
          }
          const be = await bankEntryRepository.create(
            {
              date: loanDate,
              title: label,
              entryType,
              amount: principal,
              entryClass: 'operating',
              flowType,
              bankId,
              notes: notes || null,
              reference:
                (body.referenceNumber !== undefined
                  ? body.referenceNumber?.trim() || null
                  : current.referenceNumber) ?? null,
              capexOpex: 'other',
              source: 'loan',
              loanId: id,
              agencyId: resolved.agencyId ?? null,
              vendorId: resolved.vendorId ?? null,
              previousBalance: 0,
              balanceAfter: 0,
              createdById: createdById ?? null,
            } as unknown as BankCreate,
            tx,
          )
          linkedBankEntryId = be.id
          bankIdsToRecalc.add(bankId)
        }

        for (const bankId of bankIdsToRecalc) {
          await recalculateBankSnapshots(tx, bankId)
        }

        await loanRepository.update(
          id,
          {
            loanType,
            partyType,
            lenderBank: resolved.lenderBankId
              ? { connect: { id: resolved.lenderBankId } }
              : { disconnect: true },
            agency: resolved.agencyId
              ? { connect: { id: resolved.agencyId } }
              : { disconnect: true },
            vendor: resolved.vendorId
              ? { connect: { id: resolved.vendorId } }
              : { disconnect: true },
            title,
            principalAmount: principal,
            interestType,
            interestRate,
            loanDate,
            dueDate,
            ...(body.emiFrequency !== undefined ? { emiFrequency: body.emiFrequency } : {}),
            ...(body.referenceNumber !== undefined
              ? { referenceNumber: body.referenceNumber?.trim() || null }
              : {}),
            ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
            fundingMode,
            fundingBank: fundingBankId
              ? { connect: { id: fundingBankId } }
              : { disconnect: true },
            outstandingPrincipal: principal,
            outstandingInterest: 0,
            totalOutstanding: principal,
            ...(body.status !== undefined ? { status: body.status } : {}),
            linkedCashEntry: linkedCashEntryId
              ? { connect: { id: linkedCashEntryId } }
              : { disconnect: true },
            linkedBankEntry: linkedBankEntryId
              ? { connect: { id: linkedBankEntryId } }
              : { disconnect: true },
          },
          tx,
        )
      } else {
        await loanRepository.update(
          id,
          {
            ...(body.partyType !== undefined ||
            body.lenderBankId !== undefined ||
            body.agencyId !== undefined ||
            body.vendorId !== undefined
              ? {
                  partyType,
                  lenderBank: resolved.lenderBankId
                    ? { connect: { id: resolved.lenderBankId } }
                    : { disconnect: true },
                  agency: resolved.agencyId
                    ? { connect: { id: resolved.agencyId } }
                    : { disconnect: true },
                  vendor: resolved.vendorId
                    ? { connect: { id: resolved.vendorId } }
                    : { disconnect: true },
                }
              : {}),
            ...(body.title !== undefined ? { title } : {}),
            ...(body.dueDate !== undefined ? { dueDate } : {}),
            ...(body.emiFrequency !== undefined ? { emiFrequency: body.emiFrequency } : {}),
            ...(body.referenceNumber !== undefined
              ? { referenceNumber: body.referenceNumber?.trim() || null }
              : {}),
            ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
            ...(body.status !== undefined ? { status: body.status } : {}),
            ...(body.interestType !== undefined ? { interestType } : {}),
            ...(body.interestRate !== undefined ? { interestRate } : {}),
          },
          tx,
        )
      }

      if (repaymentCount > 0 && (body.interestType !== undefined || body.interestRate !== undefined)) {
        await this.recomputeFold(id, tx)
      }
    })

    const updated = await loanRepository.findById(id)
    if (!updated) throw new NotFoundError('Loan not found')

    await logFinanceAudit(req, AuditAction.LOANS_UPDATE, 'loan', id, {
      fromStatus,
      toStatus: updated.status,
    })
    if (fromStatus !== 'closed' && updated.status === 'closed') {
      await logFinanceAudit(req, AuditAction.LOANS_CLOSED, 'loan', id)
    }

    return mapLoan(updated, { includeRepayments: true, includeDerived: true })
  }

  async remove(id: string, req: Request) {
    const current = await loanRepository.findById(id)
    if (!current) throw new NotFoundError('Loan not found')

    const bankIdsToRecalc = new Set<string>()
    let needsCashRecalc = false

    await prisma.$transaction(async (tx) => {
      const softDeleteEntry = async (
        linkedBankEntryId: string | null | undefined,
        linkedCashEntryId: string | null | undefined,
      ) => {
        if (linkedBankEntryId) {
          const entry = await tx.bankEntry.findFirst({
            where: { id: linkedBankEntryId, deletedAt: null },
          })
          if (entry) {
            await lockBankRow(tx, entry.bankId)
            await bankEntryRepository.softDelete(entry.id, tx)
            bankIdsToRecalc.add(entry.bankId)
          }
        }
        if (linkedCashEntryId) {
          const entry = await tx.cashEntry.findFirst({
            where: { id: linkedCashEntryId, deletedAt: null },
          })
          if (entry) {
            await lockCashSettings(tx)
            await cashEntryRepository.softDelete(entry.id, tx)
            needsCashRecalc = true
          }
        }
      }

      await softDeleteEntry(current.linkedBankEntryId, current.linkedCashEntryId)
      for (const r of current.repayments ?? []) {
        await softDeleteEntry(r.linkedBankEntryId, r.linkedCashEntryId)
      }

      await loanRepaymentRepository.softDeleteByLoanId(id, tx)
      await loanRepository.softDelete(id, tx)

      for (const bankId of bankIdsToRecalc) {
        await recalculateBankSnapshots(tx, bankId)
      }
      if (needsCashRecalc) {
        await recalculateCashSnapshots(tx)
      }
    })

    await logFinanceAudit(req, AuditAction.LOANS_DELETE, 'loan', id, {
      fromStatus: current.status,
    })
  }

  async recomputeFold(loanId: string, tx?: Prisma.TransactionClient) {
    const client = tx
    const loan = await loanRepository.findByIdRaw(loanId, client)
    if (!loan) throw new NotFoundError('Loan not found')

    const repayments = await loanRepaymentRepository.listByLoanId(loanId, client)
    const folded = foldRepayments({
      principalAmount: decimalToNumber(loan.principalAmount),
      interestType: loan.interestType,
      interestRate: decimalToNumber(loan.interestRate),
      loanDate: loan.loanDate,
      currentStatus: loan.status === 'cancelled' ? 'cancelled' : undefined,
      repayments: repayments.map((r) => ({
        id: r.id,
        date: r.repaymentDate,
        createdAt: r.createdAt,
        principalPaid: decimalToNumber(r.principalPaid),
        interestPaid: decimalToNumber(r.interestPaid),
      })),
    })

    for (const row of folded.rows) {
      await loanRepaymentRepository.update(
        row.id,
        {
          runningOutstandingPrincipal: row.runningOutstandingPrincipal,
          runningOutstandingInterest: row.runningOutstandingInterest,
          runningTotalOutstanding: row.runningTotalOutstanding,
        },
        client,
      )
    }

    await loanRepository.update(
      loanId,
      {
        totalPrincipalPaid: folded.totalPrincipalPaid,
        totalInterestPaid: folded.totalInterestPaid,
        outstandingPrincipal: folded.outstandingPrincipal,
        outstandingInterest: folded.outstandingInterest,
        totalOutstanding: folded.totalOutstanding,
        status: folded.status,
      },
      client,
    )

    const updated = await loanRepository.findById(loanId, client)
    if (!updated) throw new NotFoundError('Loan not found')
    return updated
  }
}

export const loanService = new LoanService()
