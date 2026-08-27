import type { Loan, Prisma } from '@prisma/client'
import { prisma } from '../../database/prisma.client.js'
import { loanRepaymentRepository } from '../../repositories/loanRepayment.repository.js'
import { loanRepository } from '../../repositories/loan.repository.js'
import { bankEntryRepository } from '../../repositories/bankEntry.repository.js'
import { cashEntryRepository } from '../../repositories/cashEntry.repository.js'
import { decimalToNumber, parseDateOnly, round2 } from '../../shared/finance/money.js'
import {
  assertBankDebitAllowed,
  assertCashDebitAllowed,
  lockBankRow,
  lockCashSettings,
  recalculateBankSnapshots,
  recalculateCashSnapshots,
} from '../finance/balance.service.js'
import { allocateRepaymentInterestFirst, summarizeOutstanding } from '../loan/computeLoan.js'
import { loanService } from '../loan.service.js'
import type { ValidatedLoanRow } from './types.js'

type BankCreate = Parameters<typeof bankEntryRepository.create>[0]
type CashCreate = Parameters<typeof cashEntryRepository.create>[0]

/** Matches New Loan: Company → agency only; Individual → vendor only. */
export type LoanPartyForImport = {
  partyType: 'company' | 'individual'
  agencyId?: string
  vendorId?: string
  districtId?: string | null
}

/**
 * Persist-time loan party resolve (Agency-first, then Vendor).
 * Does not create or dual-link masters — same as New Loan Company / Individual.
 */
export async function resolveLoanPartyForImport(opts: {
  partyName: string
  vendorId?: string
  agencyId?: string
}): Promise<LoanPartyForImport> {
  const name = opts.partyName.trim()

  if (name) {
    const agencyByName = await prisma.agency.findFirst({
      where: { deletedAt: null, status: 'active', name: { equals: name, mode: 'insensitive' } },
      select: { id: true, districtId: true },
      orderBy: { createdAt: 'asc' },
    })
    if (agencyByName) {
      return {
        partyType: 'company',
        agencyId: agencyByName.id,
        districtId: agencyByName.districtId,
      }
    }
  }

  if (opts.agencyId) {
    const agencyById = await prisma.agency.findFirst({
      where: { id: opts.agencyId, deletedAt: null, status: 'active' },
      select: { id: true, districtId: true },
    })
    if (agencyById) {
      return {
        partyType: 'company',
        agencyId: agencyById.id,
        districtId: agencyById.districtId,
      }
    }
  }

  if (name) {
    const vendorByName = await prisma.vendor.findFirst({
      where: { deletedAt: null, status: 'active', name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    })
    if (vendorByName) {
      return { partyType: 'individual', vendorId: vendorByName.id }
    }
  }

  if (opts.vendorId) {
    const vendorById = await prisma.vendor.findFirst({
      where: { id: opts.vendorId, deletedAt: null, status: 'active' },
      select: { id: true },
    })
    if (vendorById) {
      return { partyType: 'individual', vendorId: vendorById.id }
    }
  }

  throw new Error(
    `Party "${name || 'unknown'}" not found in Agency Master or Vendor Master. Add the party under Masters, then retry.`,
  )
}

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

function topUpLabel(title: string, loanType: 'taken' | 'given'): string {
  return `${loanType === 'taken' ? 'Loan taken — ' : 'Loan given — '}${title.trim()} (additional)`
}

/** Active loan only — closed loans are never reused (new lending cycle). */
export async function findMatchingLoanForImport(opts: {
  partyName: string
  loanType: 'taken' | 'given'
  vendorId?: string
  agencyId?: string
}): Promise<Loan | null> {
  const title = opts.partyName.trim()
  if (!title) return null

  // Match by loan title only. Do not OR on party id alone — that wrongly
  // reuses another party's loan when Site/Contractor keys differ from Party Name.
  return prisma.loan.findFirst({
    where: {
      deletedAt: null,
      loanType: opts.loanType,
      status: 'active',
      title: { equals: title, mode: 'insensitive' },
    },
    orderBy: [{ loanDate: 'desc' }, { createdAt: 'desc' }],
  })
}

async function createLedgerEntry(
  opts: {
    row: ValidatedLoanRow
    title: string
    entryType: 'credit' | 'debit'
    flowType: 'income' | 'expense'
    amount: number
    loanId: string
    party: { vendorId?: string | null; agencyId?: string | null; districtId?: string | null }
    createdById: string | null
    notes?: string | null
  },
  tx: Prisma.TransactionClient,
): Promise<{ bankEntryId?: string; cashEntryId?: string; entryId: string }> {
  const { row, title, entryType, flowType, amount, loanId, party, createdById, notes } = opts
  const fundingMode = row.fundingMode ?? 'bank'

  if (fundingMode === 'cash') {
    await lockCashSettings(tx)
    if (entryType === 'debit') {
      await assertCashDebitAllowed(tx, amount)
    }
    const cashEntry = await cashEntryRepository.create(
      {
        date: parseDateOnly(row.date),
        title,
        entryType,
        amount,
        entryClass: 'operating',
        flowType,
        notes: notes || null,
        reference: row.reference?.trim() || null,
        capexOpex: 'other',
        source: 'loan',
        loan: { connect: { id: loanId } },
        agency: party.agencyId ? { connect: { id: party.agencyId } } : undefined,
        vendor: party.vendorId ? { connect: { id: party.vendorId } } : undefined,
        previousBalance: 0,
        balanceAfter: 0,
        createdBy: createdById ? { connect: { id: createdById } } : undefined,
      } as unknown as CashCreate,
      tx,
    )
    return { cashEntryId: cashEntry.id, entryId: cashEntry.id }
  }

  const bankId = row.bankId!
  await lockBankRow(tx, bankId)
  if (entryType === 'debit') {
    await assertBankDebitAllowed(tx, bankId, amount)
  }
  const bankEntry = await bankEntryRepository.create(
    {
      date: parseDateOnly(row.date),
      title,
      entryType,
      amount,
      entryClass: 'operating',
      flowType,
      bank: { connect: { id: bankId } },
      notes: notes || null,
      reference: row.reference?.trim() || null,
      capexOpex: 'other',
      source: 'loan',
      loan: { connect: { id: loanId } },
      agency: party.agencyId ? { connect: { id: party.agencyId } } : undefined,
      vendor: party.vendorId ? { connect: { id: party.vendorId } } : undefined,
      district: party.districtId ? { connect: { id: party.districtId } } : undefined,
      previousBalance: 0,
      balanceAfter: 0,
      createdBy: createdById ? { connect: { id: createdById } } : undefined,
    } as unknown as BankCreate,
    tx,
  )
  return { bankEntryId: bankEntry.id, entryId: bankEntry.id }
}

async function createLoanDisbursementFromImport(
  row: ValidatedLoanRow,
  party: LoanPartyForImport,
  loanType: 'taken' | 'given',
  createdById: string | null,
  tx: Prisma.TransactionClient,
): Promise<{ loanId: string; entryId: string; bankEntryId?: string; cashEntryId?: string }> {
  const amount = round2(row.amount)
  const partyType = party.partyType
  const { entryType, flowType } = disbursementDirection(loanType)
  const label = disbursementLabel(row.title, loanType)
  const notes = [row.notes, row.reference ? `Ref: ${row.reference}` : ''].filter(Boolean).join(' — ')
  const fundingMode = row.fundingMode ?? 'bank'

  const loan = await loanRepository.create(
    {
      loanType,
      partyType,
      agency:
        partyType === 'company' && party.agencyId
          ? { connect: { id: party.agencyId } }
          : undefined,
      vendor:
        partyType === 'individual' && party.vendorId
          ? { connect: { id: party.vendorId } }
          : undefined,
      title: row.title.trim(),
      principalAmount: amount,
      interestType: 'none',
      interestRate: 0,
      loanDate: parseDateOnly(row.date),
      emiFrequency: 'none',
      status: 'active',
      referenceNumber: row.reference?.trim() || null,
      notes: row.notes?.trim() || null,
      fundingMode,
      fundingBank:
        fundingMode === 'bank' && row.bankId
          ? { connect: { id: row.bankId } }
          : undefined,
      totalPrincipalPaid: 0,
      totalInterestPaid: 0,
      outstandingPrincipal: amount,
      outstandingInterest: 0,
      totalOutstanding: amount,
      createdBy: createdById ? { connect: { id: createdById } } : undefined,
    },
    tx,
  )

  const ledger = await createLedgerEntry(
    {
      row,
      title: label,
      entryType,
      flowType,
      amount,
      loanId: loan.id,
      party: {
        agencyId: partyType === 'company' ? party.agencyId : null,
        vendorId: partyType === 'individual' ? party.vendorId : null,
        districtId: partyType === 'company' ? party.districtId : null,
      },
      createdById,
      notes: notes || null,
    },
    tx,
  )

  await loanRepository.update(
    loan.id,
    {
      linkedBankEntry: ledger.bankEntryId
        ? { connect: { id: ledger.bankEntryId } }
        : undefined,
      linkedCashEntry: ledger.cashEntryId
        ? { connect: { id: ledger.cashEntryId } }
        : undefined,
    },
    tx,
  )

  return { loanId: loan.id, ...ledger }
}

async function topUpLoanDisbursementFromImport(
  row: ValidatedLoanRow,
  loan: Loan,
  createdById: string | null,
  tx: Prisma.TransactionClient,
): Promise<{ loanId: string; entryId: string; bankEntryId?: string; cashEntryId?: string }> {
  const amount = round2(row.amount)
  const { entryType, flowType } = disbursementDirection(loan.loanType)
  const label = topUpLabel(loan.title, loan.loanType)
  const notes = [row.notes, row.reference ? `Ref: ${row.reference}` : ''].filter(Boolean).join(' — ')

  const nextPrincipal = round2(decimalToNumber(loan.principalAmount) + amount)
  const nextOutstanding = round2(decimalToNumber(loan.outstandingPrincipal) + amount)
  const nextTotal = round2(decimalToNumber(loan.totalOutstanding) + amount)

  await loanRepository.update(
    loan.id,
    {
      principalAmount: nextPrincipal,
      outstandingPrincipal: nextOutstanding,
      totalOutstanding: nextTotal,
    },
    tx,
  )

  const ledger = await createLedgerEntry(
    {
      row,
      title: label,
      entryType,
      flowType,
      amount,
      loanId: loan.id,
      party: {
        vendorId: loan.vendorId,
        agencyId: loan.agencyId,
      },
      createdById,
      notes: notes || null,
    },
    tx,
  )

  return { loanId: loan.id, ...ledger }
}

async function createLoanRepaymentFromImport(
  row: ValidatedLoanRow,
  loan: Loan,
  createdById: string | null,
  tx: Prisma.TransactionClient,
): Promise<{
  loanId: string
  entryId: string
  bankEntryId?: string
  cashEntryId?: string
  repaymentId: string
}> {
  if (loan.status !== 'active') {
    throw new Error(`Loan "${loan.title}" is ${loan.status} — cannot add repayment`)
  }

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
  const fundingMode = row.fundingMode ?? 'bank'

  const ledger = await createLedgerEntry(
    {
      row,
      title: repaymentLabel(loan.title, row.notes),
      entryType,
      flowType,
      amount: paidAmount,
      loanId: loan.id,
      party: {
        vendorId: loan.vendorId,
        agencyId: loan.agencyId,
      },
      createdById,
      notes: row.notes?.trim() || null,
    },
    tx,
  )

  const repayment = await loanRepaymentRepository.create(
    {
      loan: { connect: { id: loan.id } },
      repaymentDate: parseDateOnly(row.date),
      paidAmount,
      principalPaid,
      interestPaid,
      paymentMode: fundingMode,
      bank:
        fundingMode === 'bank' && row.bankId
          ? { connect: { id: row.bankId } }
          : undefined,
      referenceNumber: row.reference?.trim() || null,
      remarks: row.notes?.trim() || null,
      linkedBankEntry: ledger.bankEntryId
        ? { connect: { id: ledger.bankEntryId } }
        : undefined,
      linkedCashEntry: ledger.cashEntryId
        ? { connect: { id: ledger.cashEntryId } }
        : undefined,
    },
    tx,
  )

  await loanService.recomputeFold(loan.id, tx)

  return {
    loanId: loan.id,
    entryId: ledger.entryId,
    bankEntryId: ledger.bankEntryId,
    cashEntryId: ledger.cashEntryId,
    repaymentId: repayment.id,
  }
}

export type LoanImportPersistResult = {
  loanId: string
  entryId: string
  bankEntryId?: string
  cashEntryId?: string
  action: 'created' | 'repayment' | 'top_up'
}

export async function processLoanImportRow(
  row: ValidatedLoanRow,
  createdById: string | null,
): Promise<LoanImportPersistResult> {
  const fundingMode = row.fundingMode ?? 'bank'
  if (fundingMode === 'bank' && !row.bankId) {
    throw new Error(`Bank Type "${row.bankType}" not resolved`)
  }

  const partyLinks = await resolveLoanPartyForImport({
    partyName: row.partyName?.trim() || row.title,
    vendorId: row.vendorId,
    agencyId: row.agencyId,
  })
  const loanType = inferLoanType(row.operation)
  const repayment = isLoanRepaymentRow(loanType, row.operation)

  const existing = await findMatchingLoanForImport({
    partyName: row.title,
    loanType,
    vendorId: partyLinks.vendorId,
    agencyId: partyLinks.agencyId,
  })

  if (repayment && !existing) {
    throw new Error(
      `No active ${loanType} loan found for "${row.title}" — create disbursement row first`,
    )
  }

  return prisma.$transaction(async (tx) => {
    if (existing && repayment) {
      const result = await createLoanRepaymentFromImport(row, existing, createdById, tx)
      if (fundingMode === 'cash') await recalculateCashSnapshots(tx)
      else await recalculateBankSnapshots(tx, row.bankId!)
      return { ...result, action: 'repayment' as const }
    }

    if (existing && !repayment) {
      // Active loan already exists → top-up (one master, many transactions)
      const topped = await topUpLoanDisbursementFromImport(row, existing, createdById, tx)
      if (fundingMode === 'cash') await recalculateCashSnapshots(tx)
      else await recalculateBankSnapshots(tx, row.bankId!)
      return { ...topped, action: 'top_up' as const }
    }

    // No active loan (closed-only or none) → new Loan master
    const created = await createLoanDisbursementFromImport(
      row,
      partyLinks,
      loanType,
      createdById,
      tx,
    )
    if (fundingMode === 'cash') await recalculateCashSnapshots(tx)
    else await recalculateBankSnapshots(tx, row.bankId!)
    return { ...created, action: 'created' as const }
  })
}
