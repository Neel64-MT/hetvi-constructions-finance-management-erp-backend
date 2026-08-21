import type { Loan, Prisma } from '@prisma/client'
import { prisma } from '../../database/prisma.client.js'
import { loanRepaymentRepository } from '../../repositories/loanRepayment.repository.js'
import { loanRepository } from '../../repositories/loan.repository.js'
import { bankEntryRepository } from '../../repositories/bankEntry.repository.js'
import { decimalToNumber, parseDateOnly, round2 } from '../../shared/finance/money.js'
import { resolveImportPartyLinks } from '../billImport/agencyResolve.js'
import {
  assertBankDebitAllowed,
  lockBankRow,
  recalculateBankSnapshots,
} from '../finance/balance.service.js'
import { allocateRepaymentInterestFirst, summarizeOutstanding } from '../loan/computeLoan.js'
import { loanService } from '../loan.service.js'
import type { ValidatedLoanRow } from './types.js'

type BankCreate = Parameters<typeof bankEntryRepository.create>[0]

export function inferLoanType(operation: 'income' | 'expense'): 'taken' | 'given' {
  return operation === 'income' ? 'taken' : 'given'
}

/** Expense on taken / income on given → repayment on an existing loan. */
export function isLoanRepaymentRow(
  loanType: 'taken' | 'given',
  operation: 'income' | 'expense',
): boolean {
  return loanType === 'taken' ? operation === 'expense' : operation === 'income'
}

/** Lightweight loan snapshot for sync classify-time matching. */
export type ActiveLoanLookup = {
  id: string
  title: string
  loanType: 'taken' | 'given'
  vendorId: string | null
  agencyId: string | null
}

/**
 * Find an active loan that matches party and whose loan type treats this
 * operation as a repayment (used for non-Loan Type auto-link).
 */
export function matchActiveLoanForRepayment(
  loans: ActiveLoanLookup[],
  opts: {
    partyName: string
    operation: 'income' | 'expense'
    vendorId?: string
    agencyId?: string
  },
): ActiveLoanLookup | undefined {
  const title = opts.partyName.trim().toLowerCase()
  if (!title && !opts.vendorId && !opts.agencyId) return undefined

  const matches = loans.filter((loan) => {
    if (!isLoanRepaymentRow(loan.loanType, opts.operation)) return false
    if (title && loan.title.trim().toLowerCase() === title) return true
    if (opts.vendorId && loan.vendorId === opts.vendorId) return true
    if (opts.agencyId && loan.agencyId === opts.agencyId) return true
    return false
  })
  return matches[0]
}

function disbursementDirection(loanType: 'taken' | 'given'): {
  entryType: 'credit' | 'debit'
  flowType: 'income' | 'expense'
} {
  return loanType === 'taken'
    ? { entryType: 'credit', flowType: 'income' }
    : { entryType: 'debit', flowType: 'expense' }
}

function repaymentDirection(loanType: 'taken' | 'given'): {
  entryType: 'credit' | 'debit'
  flowType: 'income' | 'expense'
} {
  return loanType === 'taken'
    ? { entryType: 'debit', flowType: 'expense' }
    : { entryType: 'credit', flowType: 'income' }
}

function disbursementLabel(title: string, loanType: 'taken' | 'given'): string {
  return `${loanType === 'taken' ? 'Loan taken — ' : 'Loan given — '}${title.trim()}`
}

function repaymentLabel(title: string, remarks?: string | null): string {
  const suffix = remarks?.trim() ? ` — ${remarks.trim()}` : ''
  return `Repayment — ${title.trim()}${suffix}`
}

export async function findMatchingLoanForImport(opts: {
  partyName: string
  loanType: 'taken' | 'given'
  vendorId?: string
  agencyId?: string
  forRepayment?: boolean
}): Promise<Loan | null> {
  const title = opts.partyName.trim()
  if (!title) return null

  const or: Prisma.LoanWhereInput[] = [
    { title: { equals: title, mode: 'insensitive' } },
  ]
  if (opts.vendorId) or.push({ vendorId: opts.vendorId })
  if (opts.agencyId) or.push({ agencyId: opts.agencyId })

  return prisma.loan.findFirst({
    where: {
      deletedAt: null,
      loanType: opts.loanType,
      status: opts.forRepayment ? 'active' : { in: ['active', 'closed'] },
      OR: or,
    },
    orderBy: [{ loanDate: 'desc' }, { createdAt: 'desc' }],
  })
}

async function createLoanDisbursementFromImport(
  row: ValidatedLoanRow,
  party: { vendorId: string; agencyId: string; districtId?: string | null },
  loanType: 'taken' | 'given',
  createdById: string | null,
  tx: Prisma.TransactionClient,
): Promise<{ loanId: string; bankEntryId: string }> {
  const bankId = row.bankId!
  const amount = round2(row.amount)
  const partyType = party.agencyId && !party.vendorId ? 'company' : 'individual'
  const { entryType, flowType } = disbursementDirection(loanType)
  const label = disbursementLabel(row.title, loanType)
  const notes = [row.notes, row.reference ? `Ref: ${row.reference}` : ''].filter(Boolean).join(' — ')

  await lockBankRow(tx, bankId)
  if (entryType === 'debit') {
    await assertBankDebitAllowed(tx, bankId, amount)
  }

  const loan = await loanRepository.create(
    {
      loanType,
      partyType,
      agency: party.agencyId ? { connect: { id: party.agencyId } } : undefined,
      vendor: party.vendorId ? { connect: { id: party.vendorId } } : undefined,
      title: row.title.trim(),
      principalAmount: amount,
      interestType: 'none',
      interestRate: 0,
      loanDate: parseDateOnly(row.date),
      emiFrequency: 'none',
      status: 'active',
      referenceNumber: row.reference?.trim() || null,
      notes: row.notes?.trim() || null,
      fundingMode: 'bank',
      fundingBank: { connect: { id: bankId } },
      totalPrincipalPaid: 0,
      totalInterestPaid: 0,
      outstandingPrincipal: amount,
      outstandingInterest: 0,
      totalOutstanding: amount,
      createdBy: createdById ? { connect: { id: createdById } } : undefined,
    },
    tx,
  )

  const bankEntry = await bankEntryRepository.create(
    {
      date: parseDateOnly(row.date),
      title: label,
      entryType,
      amount,
      entryClass: 'operating',
      flowType,
      bank: { connect: { id: bankId } },
      notes: notes || null,
      reference: row.reference?.trim() || null,
      capexOpex: 'other',
      source: 'loan',
      loan: { connect: { id: loan.id } },
      agency: party.agencyId ? { connect: { id: party.agencyId } } : undefined,
      vendor: party.vendorId ? { connect: { id: party.vendorId } } : undefined,
      district: party.districtId ? { connect: { id: party.districtId } } : undefined,
      previousBalance: 0,
      balanceAfter: 0,
      createdBy: createdById ? { connect: { id: createdById } } : undefined,
    } as unknown as BankCreate,
    tx,
  )

  await loanRepository.update(
    loan.id,
    { linkedBankEntry: { connect: { id: bankEntry.id } } },
    tx,
  )

  return { loanId: loan.id, bankEntryId: bankEntry.id }
}

async function createLoanRepaymentFromImport(
  row: ValidatedLoanRow,
  loan: Loan,
  createdById: string | null,
  tx: Prisma.TransactionClient,
): Promise<{ loanId: string; bankEntryId: string; repaymentId: string }> {
  if (loan.status !== 'active') {
    throw new Error(`Loan "${loan.title}" is ${loan.status} — cannot add repayment`)
  }

  const bankId = row.bankId!
  const outstandingPrincipal = decimalToNumber(loan.outstandingPrincipal)
  const existingRepayments = await loanRepaymentRepository.listByLoanId(loan.id, tx)
  const summary = summarizeOutstanding({
    principalAmount: decimalToNumber(loan.principalAmount),
    interestType: loan.interestType,
    interestRate: decimalToNumber(loan.interestRate),
    loanDate: loan.loanDate,
    totalPrincipalPaid: decimalToNumber(loan.totalPrincipalPaid),
    totalInterestPaid: decimalToNumber(loan.totalInterestPaid),
    repayments: existingRepayments.map((r) => ({
      id: r.id,
      date: r.repaymentDate,
      createdAt: r.createdAt,
      principalPaid: decimalToNumber(r.principalPaid),
      interestPaid: decimalToNumber(r.interestPaid),
    })),
    asOfDate: parseDateOnly(row.date),
  })
  const split = allocateRepaymentInterestFirst({
    paidAmount: round2(row.amount),
    outstandingPrincipal: summary.outstandingPrincipal,
    outstandingInterest: summary.outstandingInterest,
  })
  const { paidAmount, principalPaid, interestPaid } = split
  if (paidAmount <= 0) {
    throw new Error(`Repayment amount for loan "${loan.title}" must be greater than 0`)
  }
  const { entryType, flowType } = repaymentDirection(loan.loanType)

  await lockBankRow(tx, bankId)
  if (entryType === 'debit') {
    await assertBankDebitAllowed(tx, bankId, paidAmount)
  }

  const bankEntry = await bankEntryRepository.create(
    {
      date: parseDateOnly(row.date),
      title: repaymentLabel(loan.title, row.notes),
      entryType,
      amount: paidAmount,
      entryClass: 'operating',
      flowType,
      bank: { connect: { id: bankId } },
      notes: row.notes?.trim() || null,
      reference: row.reference?.trim() || null,
      capexOpex: 'other',
      source: 'loan',
      loan: { connect: { id: loan.id } },
      agency: loan.agencyId ? { connect: { id: loan.agencyId } } : undefined,
      vendor: loan.vendorId ? { connect: { id: loan.vendorId } } : undefined,
      previousBalance: 0,
      balanceAfter: 0,
      createdBy: createdById ? { connect: { id: createdById } } : undefined,
    } as unknown as BankCreate,
    tx,
  )

  const repayment = await loanRepaymentRepository.create(
    {
      loan: { connect: { id: loan.id } },
      repaymentDate: parseDateOnly(row.date),
      paidAmount,
      principalPaid,
      interestPaid,
      paymentMode: 'bank',
      bank: { connect: { id: bankId } },
      referenceNumber: row.reference?.trim() || null,
      remarks: row.notes?.trim() || null,
      linkedBankEntry: { connect: { id: bankEntry.id } },
    },
    tx,
  )

  await loanService.recomputeFold(loan.id, tx)

  return { loanId: loan.id, bankEntryId: bankEntry.id, repaymentId: repayment.id }
}

export async function processLoanImportRow(
  row: ValidatedLoanRow,
  createdById: string | null,
): Promise<{ loanId: string; bankEntryId: string; action: 'created' | 'repayment' }> {
  if (!row.bankId) throw new Error(`Bank Type "${row.bankType}" not resolved`)

  const partyLinks = await resolveImportPartyLinks(row)
  const loanType = inferLoanType(row.operation)
  const repayment = isLoanRepaymentRow(loanType, row.operation)

  const existing = await findMatchingLoanForImport({
    partyName: row.title,
    loanType,
    vendorId: partyLinks.vendorId,
    agencyId: partyLinks.agencyId,
    forRepayment: repayment,
  })

  if (repayment && !existing) {
    throw new Error(`No active ${loanType} loan found for "${row.title}" — create disbursement row first`)
  }

  return prisma.$transaction(async (tx) => {
    if (existing) {
      if (repayment) {
        const result = await createLoanRepaymentFromImport(row, existing, createdById, tx)
        await recalculateBankSnapshots(tx, row.bankId!)
        return { ...result, action: 'repayment' as const }
      }
      if (existing.linkedBankEntryId) {
        throw new Error(`Loan "${existing.title}" already exists — use expense/income repayment row or a different party name`)
      }
    }

    const created = await createLoanDisbursementFromImport(
      row,
      {
        vendorId: partyLinks.vendorId,
        agencyId: partyLinks.agencyId,
        districtId: partyLinks.districtId,
      },
      loanType,
      createdById,
      tx,
    )
    await recalculateBankSnapshots(tx, row.bankId!)
    return { ...created, action: 'created' as const }
  })
}
