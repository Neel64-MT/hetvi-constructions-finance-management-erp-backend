import type { CashDailyBalance, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'
import { parseDateOnly } from '../shared/finance/money.js'

export class CashDailyBalanceRepository {
  findByDate(date: string, tx?: Prisma.TransactionClient): Promise<CashDailyBalance | null> {
    const client = tx ?? prisma
    return client.cashDailyBalance.findUnique({
      where: { date: parseDateOnly(date) },
    })
  }

  findLatestBefore(date: string, tx?: Prisma.TransactionClient): Promise<CashDailyBalance | null> {
    const client = tx ?? prisma
    return client.cashDailyBalance.findFirst({
      where: { date: { lt: parseDateOnly(date) } },
      orderBy: { date: 'desc' },
    })
  }

  list(skip: number, take: number) {
    return prisma.$transaction([
      prisma.cashDailyBalance.findMany({
        skip,
        take,
        orderBy: { date: 'desc' },
      }),
      prisma.cashDailyBalance.count(),
    ])
  }

  create(
    data: {
      date: string
      openingBalance: number
      totalIncome: number
      totalExpense: number
      closingBalance: number
      closedAt: Date
    },
    tx?: Prisma.TransactionClient,
  ): Promise<CashDailyBalance> {
    const client = tx ?? prisma
    return client.cashDailyBalance.create({
      data: {
        date: parseDateOnly(data.date),
        openingBalance: data.openingBalance,
        totalIncome: data.totalIncome,
        totalExpense: data.totalExpense,
        closingBalance: data.closingBalance,
        closedAt: data.closedAt,
      },
    })
  }
}

export const cashDailyBalanceRepository = new CashDailyBalanceRepository()
