import { decimalToNumber, formatDateOnly } from './money.js'
import { foldRepayments } from '../../services/loan/computeLoan.js'
import type { LoanWithRelations } from '../../repositories/loan.repository.js'
import type { LoanRepaymentWithRelations } from '../../repositories/loanRepayment.repository.js'

type LoanListRow = Omit<LoanWithRelations, 'repayments'> & {
  repayments?: LoanWithRelations['repayments']
}

export interface LoanRepaymentDto {
  id: string
  loanId: string
  date: string
  paidAmount: number
  principalPaid: number
  interestPaid: number
  paymentMode: 'bank' | 'cash'
  bankId?: string | null
  bankName?: string
  referenceNumber?: string
  remarks?: string
  runningOutstandingPrincipal: number
  runningOutstandingInterest: number
  runningTotalOutstanding: number
  linkedCashEntryId?: string | null
  linkedBankEntryId?: string | null
  createdAt: string
  updatedAt: string
}

export interface LoanDto {
  id: string
  loanType: 'taken' | 'given'
  partyType: 'bank' | 'individual' | 'company'
  /** Derived for frontend migration: bank when partyType=bank, else party. */
  loanSource: 'bank' | 'party'
  lenderBankId?: string | null
  lenderBankName?: string
  agencyId?: string | null
  agencyName?: string
  vendorId?: string | null
  vendorName?: string
  title: string
  principalAmount: number
  interestType: 'none' | 'simple' | 'compound'
  interestRate: number
  loanDate: string
  dueDate?: string | null
  emiFrequency: 'none' | 'monthly' | 'quarterly' | 'yearly'
  status: 'active' | 'closed' | 'cancelled'
  referenceNumber?: string
  notes?: string
  fundingMode: 'bank' | 'cash'
  fundingBankId?: string | null
  fundingBankName?: string
  totalPrincipalPaid: number
  totalInterestPaid: number
  outstandingPrincipal: number
  outstandingInterest: number
  totalOutstanding: number
  originalLoanAmount?: number
  accruedInterest?: number
  suggestedInterestDue?: number
  linkedCashEntryId?: string | null
  linkedBankEntryId?: string | null
  repayments?: LoanRepaymentDto[]
  createdAt: string
  updatedAt: string
}

export function mapLoanRepayment(row: LoanRepaymentWithRelations): LoanRepaymentDto {
  return {
    id: row.id,
    loanId: row.loanId,
    date: formatDateOnly(row.repaymentDate),
    paidAmount: decimalToNumber(row.paidAmount),
    principalPaid: decimalToNumber(row.principalPaid),
    interestPaid: decimalToNumber(row.interestPaid),
    paymentMode: row.paymentMode,
    bankId: row.bankId,
    bankName: row.bank?.name,
    referenceNumber: row.referenceNumber ?? undefined,
    remarks: row.remarks ?? undefined,
    runningOutstandingPrincipal: decimalToNumber(row.runningOutstandingPrincipal),
    runningOutstandingInterest: decimalToNumber(row.runningOutstandingInterest),
    runningTotalOutstanding: decimalToNumber(row.runningTotalOutstanding),
    linkedCashEntryId: row.linkedCashEntryId,
    linkedBankEntryId: row.linkedBankEntryId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export function mapLoan(
  row: LoanListRow,
  opts?: { includeRepayments?: boolean; includeDerived?: boolean; asOfDate?: Date },
): LoanDto {
  const includeRepayments = opts?.includeRepayments ?? false
  const includeDerived = opts?.includeDerived ?? false

  const dto: LoanDto = {
    id: row.id,
    loanType: row.loanType,
    partyType: row.partyType,
    loanSource: row.partyType === 'bank' ? 'bank' : 'party',
    lenderBankId: row.lenderBankId,
    lenderBankName: row.lenderBank?.name,
    agencyId: row.agencyId,
    agencyName: row.agency?.name,
    vendorId: row.vendorId,
    vendorName: row.vendor?.name,
    title: row.title,
    principalAmount: decimalToNumber(row.principalAmount),
    interestType: row.interestType,
    interestRate: decimalToNumber(row.interestRate),
    loanDate: formatDateOnly(row.loanDate),
    dueDate: row.dueDate ? formatDateOnly(row.dueDate) : null,
    emiFrequency: row.emiFrequency,
    status: row.status,
    referenceNumber: row.referenceNumber ?? undefined,
    notes: row.notes ?? undefined,
    fundingMode: row.fundingMode,
    fundingBankId: row.fundingBankId,
    fundingBankName: row.fundingBank?.name,
    totalPrincipalPaid: decimalToNumber(row.totalPrincipalPaid),
    totalInterestPaid: decimalToNumber(row.totalInterestPaid),
    outstandingPrincipal: decimalToNumber(row.outstandingPrincipal),
    outstandingInterest: decimalToNumber(row.outstandingInterest),
    totalOutstanding: decimalToNumber(row.totalOutstanding),
    linkedCashEntryId: row.linkedCashEntryId,
    linkedBankEntryId: row.linkedBankEntryId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }

  if (includeRepayments && row.repayments) {
    dto.repayments = row.repayments.map(mapLoanRepayment)
  }

  if (includeDerived) {
    if (dto.interestType === 'compound') {
      dto.originalLoanAmount = dto.principalAmount
      dto.accruedInterest = 0
      dto.suggestedInterestDue = 0
    } else {
      const repaymentLikes = (row.repayments ?? []).map((r) => ({
        id: r.id,
        date: r.repaymentDate,
        createdAt: r.createdAt,
        principalPaid: decimalToNumber(r.principalPaid),
        interestPaid: decimalToNumber(r.interestPaid),
      }))
      const folded = foldRepayments({
        principalAmount: dto.principalAmount,
        interestType: dto.interestType,
        interestRate: dto.interestRate,
        loanDate: row.loanDate,
        repayments: repaymentLikes,
        currentStatus: row.status === 'cancelled' ? 'cancelled' : undefined,
        asOfDate: opts?.asOfDate ?? new Date(),
      })
      dto.originalLoanAmount = folded.outstandingPrincipal + folded.totalPrincipalPaid
      dto.accruedInterest = folded.accruedInterest
      dto.suggestedInterestDue = folded.suggestedInterestDue
      dto.outstandingInterest = folded.outstandingInterest
      dto.outstandingPrincipal = folded.outstandingPrincipal
      dto.totalOutstanding = folded.totalOutstanding
      dto.totalPrincipalPaid = folded.totalPrincipalPaid
      dto.totalInterestPaid = folded.totalInterestPaid

      if (dto.repayments) {
        for (const rep of dto.repayments) {
          const match = folded.rows.find((f) => f.id === rep.id)
          if (match) {
            rep.runningOutstandingPrincipal = match.runningOutstandingPrincipal
            rep.runningOutstandingInterest = match.runningOutstandingInterest
            rep.runningTotalOutstanding = match.runningTotalOutstanding
          }
        }
      }
    }
  }

  return dto
}
