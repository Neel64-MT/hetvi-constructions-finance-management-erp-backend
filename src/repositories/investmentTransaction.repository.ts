import type { InvestmentTransaction, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const active: Prisma.InvestmentTransactionWhereInput = { deletedAt: null }

export const investmentTransactionInclude = {
  bank: { select: { id: true, name: true } },
} satisfies Prisma.InvestmentTransactionInclude

export type InvestmentTransactionWithRelations = Prisma.InvestmentTransactionGetPayload<{
  include: typeof investmentTransactionInclude
}>

export class InvestmentTransactionRepository {
  listByInvestmentId(
    investmentId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<InvestmentTransactionWithRelations[]> {
    const client = tx ?? prisma
    return client.investmentTransaction.findMany({
      where: { investmentId, ...active },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      include: investmentTransactionInclude,
    })
  }

  list(
    where: Prisma.InvestmentTransactionWhereInput,
    skip: number,
    take: number,
    orderBy:
      | Prisma.InvestmentTransactionOrderByWithRelationInput
      | Prisma.InvestmentTransactionOrderByWithRelationInput[],
  ) {
    const merged = { ...active, ...where }
    return prisma.$transaction([
      prisma.investmentTransaction.findMany({
        where: merged,
        skip,
        take,
        orderBy,
        include: {
          bank: { select: { id: true, name: true } },
          investment: {
            select: {
              id: true,
              investorId: true,
              investor: { select: { id: true, name: true } },
            },
          },
        },
      }),
      prisma.investmentTransaction.count({ where: merged }),
    ])
  }

  findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<InvestmentTransactionWithRelations | null> {
    const client = tx ?? prisma
    return client.investmentTransaction.findFirst({
      where: { id, ...active },
      include: investmentTransactionInclude,
    })
  }

  findByIdRaw(id: string, tx?: Prisma.TransactionClient): Promise<InvestmentTransaction | null> {
    const client = tx ?? prisma
    return client.investmentTransaction.findFirst({ where: { id, ...active } })
  }

  create(
    data: Prisma.InvestmentTransactionCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<InvestmentTransaction> {
    const client = tx ?? prisma
    return client.investmentTransaction.create({ data })
  }

  update(
    id: string,
    data: Prisma.InvestmentTransactionUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<InvestmentTransaction> {
    const client = tx ?? prisma
    return client.investmentTransaction.update({ where: { id }, data })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<InvestmentTransaction> {
    const client = tx ?? prisma
    return client.investmentTransaction.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }

  softDeleteByInvestmentId(investmentId: string, tx?: Prisma.TransactionClient) {
    const client = tx ?? prisma
    return client.investmentTransaction.updateMany({
      where: { investmentId, deletedAt: null },
      data: { deletedAt: new Date() },
    })
  }

  aggregateSums(where: Prisma.InvestmentTransactionWhereInput = {}) {
    return prisma.investmentTransaction.aggregate({
      where: { ...active, ...where },
      _count: { _all: true },
      _sum: { amount: true },
    })
  }

  groupByDate(where: Prisma.InvestmentTransactionWhereInput = {}) {
    return prisma.investmentTransaction.groupBy({
      by: ['date'],
      where: { ...active, ...where },
      _count: { _all: true },
      _sum: { amount: true },
      orderBy: { date: 'asc' },
    })
  }
}

export const investmentTransactionRepository = new InvestmentTransactionRepository()
