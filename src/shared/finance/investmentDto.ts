import type { Investor } from '@prisma/client'
import { decimalToNumber, formatDateOnly } from './money.js'
import {
  currentReturnOf,
  expectedReturnOf,
} from '../../services/investment/computeInvestment.js'
import type { InvestmentWithRelations } from '../../repositories/investment.repository.js'
import type { InvestmentTransactionWithRelations } from '../../repositories/investmentTransaction.repository.js'

export interface InvestorDto {
  id: string
  name: string
  phone: string
  email?: string
  address?: string
  status: 'active' | 'inactive'
  createdAt: string
  updatedAt: string
}

export interface InvestmentTransactionDto {
  id: string
  investmentId: string
  date: string
  amount: number
  paymentMode: 'bank' | 'cash'
  bankId?: string | null
  bankName?: string
  referenceNumber?: string
  remarks?: string
  runningGivenAmount: number
  runningPendingAmount: number
  runningProfitAmount: number
  linkedCashEntryId?: string | null
  linkedBankEntryId?: string | null
  createdAt: string
  updatedAt: string
}

export interface InvestmentDto {
  id: string
  investorId: string
  investorName?: string
  investorPhone?: string
  investorEmail?: string
  investmentAmount: number
  tentativeDealPercent: number
  givenAmount: number
  pendingAmount: number
  profitAmount: number
  profitPercent: number
  status: 'active' | 'completed' | 'profit_running'
  fundingMode: 'bank' | 'cash'
  bankId?: string | null
  bankName?: string
  notes?: string
  date: string
  endDate?: string | null
  expectedReturn?: number
  currentReturn?: number
  transactions?: InvestmentTransactionDto[]
  createdAt: string
  updatedAt: string
}

export function mapInvestor(row: Investor): InvestorDto {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email ?? undefined,
    address: row.address ?? undefined,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export function mapInvestmentTransaction(
  row: InvestmentTransactionWithRelations,
): InvestmentTransactionDto {
  return {
    id: row.id,
    investmentId: row.investmentId,
    date: formatDateOnly(row.date),
    amount: decimalToNumber(row.amount),
    paymentMode: row.paymentMode,
    bankId: row.bankId,
    bankName: row.bank?.name,
    referenceNumber: row.referenceNumber ?? undefined,
    remarks: row.remarks ?? undefined,
    runningGivenAmount: decimalToNumber(row.runningGivenAmount),
    runningPendingAmount: decimalToNumber(row.runningPendingAmount),
    runningProfitAmount: decimalToNumber(row.runningProfitAmount),
    linkedCashEntryId: row.linkedCashEntryId,
    linkedBankEntryId: row.linkedBankEntryId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

type InvestmentListRow = {
  id: string
  investorId: string
  investmentAmount: { toNumber(): number }
  tentativeDealPercent: { toNumber(): number }
  givenAmount: { toNumber(): number }
  pendingAmount: { toNumber(): number }
  profitAmount: { toNumber(): number }
  profitPercent: { toNumber(): number }
  status: 'active' | 'completed' | 'profit_running'
  fundingMode: 'bank' | 'cash'
  bankId: string | null
  notes: string | null
  date: Date
  endDate: Date | null
  createdAt: Date
  updatedAt: Date
  investor?: { id: string; name: string; phone: string; email: string | null } | null
  bank?: { id: string; name: string } | null
}

export function mapInvestment(
  row: InvestmentWithRelations | InvestmentListRow,
  options?: { includeTransactions?: boolean; includeDerived?: boolean },
): InvestmentDto {
  const investmentAmount = decimalToNumber(row.investmentAmount)
  const tentativeDealPercent = decimalToNumber(row.tentativeDealPercent)
  const givenAmount = decimalToNumber(row.givenAmount)
  const profitAmount = decimalToNumber(row.profitAmount)

  const base: InvestmentDto = {
    id: row.id,
    investorId: row.investorId,
    investorName: row.investor?.name,
    investorPhone: row.investor?.phone,
    investorEmail: row.investor?.email ?? undefined,
    investmentAmount,
    tentativeDealPercent,
    givenAmount,
    pendingAmount: decimalToNumber(row.pendingAmount),
    profitAmount,
    profitPercent: decimalToNumber(row.profitPercent),
    status: row.status,
    fundingMode: row.fundingMode,
    bankId: row.bankId,
    bankName: row.bank?.name,
    notes: row.notes ?? undefined,
    date: formatDateOnly(row.date),
    endDate: row.endDate ? formatDateOnly(row.endDate) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }

  if (options?.includeDerived !== false) {
    base.expectedReturn = expectedReturnOf(investmentAmount, tentativeDealPercent)
    base.currentReturn = currentReturnOf(givenAmount, profitAmount)
  }

  if (
    options?.includeTransactions !== false &&
    'transactions' in row &&
    Array.isArray(row.transactions)
  ) {
    base.transactions = row.transactions.map(mapInvestmentTransaction)
  }

  return base
}

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '')
}

export function phoneMatchKey(phone: string): string {
  const digits = normalizePhoneDigits(phone)
  return digits.length > 10 ? digits.slice(-10) : digits
}
