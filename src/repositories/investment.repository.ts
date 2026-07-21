import type { Investment, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const active: Prisma.InvestmentWhereInput = { deletedAt: null }

export const investmentInclude = {
  investor: { select: { id: true, name: true, phone: true, email: true } },
  bank: { select: { id: true, name: true } },
  transactions: {
    where: { deletedAt: null },
    orderBy: [{ date: 'asc' as const }, { createdAt: 'asc' as const }],
    include: {
      bank: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.InvestmentInclude

export type InvestmentWithRelations = Prisma.InvestmentGetPayload<{
  include: typeof investmentInclude
}>

export class InvestmentRepository {
  list(
    where: Prisma.InvestmentWhereInput,
    skip: number,
    take: number,
    orderBy:
      | Prisma.InvestmentOrderByWithRelationInput
      | Prisma.InvestmentOrderByWithRelationInput[],
  ) {
    const merged = { ...active, ...where }
    return prisma.$transaction([
      prisma.investment.findMany({
        where: merged,
        skip,
        take,
        orderBy,
        include: {
          investor: { select: { id: true, name: true, phone: true, email: true } },
          bank: { select: { id: true, name: true } },
        },
      }),
      prisma.investment.count({ where: merged }),
    ])
  }

  findById(id: string, tx?: Prisma.TransactionClient): Promise<InvestmentWithRelations | null> {
    const client = tx ?? prisma
    return client.investment.findFirst({
      where: { id, ...active },
      include: investmentInclude,
    })
  }

  findByIdRaw(id: string, tx?: Prisma.TransactionClient): Promise<Investment | null> {
    const client = tx ?? prisma
    return client.investment.findFirst({ where: { id, ...active } })
  }

  create(data: Prisma.InvestmentCreateInput, tx?: Prisma.TransactionClient): Promise<Investment> {
    const client = tx ?? prisma
    return client.investment.create({ data })
  }

  update(
    id: string,
    data: Prisma.InvestmentUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Investment> {
    const client = tx ?? prisma
    return client.investment.update({ where: { id }, data })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<Investment> {
    const client = tx ?? prisma
    return client.investment.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }

  aggregateSums(where: Prisma.InvestmentWhereInput = {}) {
    return prisma.investment.aggregate({
      where: { ...active, ...where },
      _count: { _all: true },
      _sum: {
        investmentAmount: true,
        givenAmount: true,
        pendingAmount: true,
        profitAmount: true,
      },
    })
  }

  groupByInvestor(where: Prisma.InvestmentWhereInput = {}) {
    return prisma.investment.groupBy({
      by: ['investorId'],
      where: { ...active, ...where },
      _count: { _all: true },
      _sum: {
        investmentAmount: true,
        givenAmount: true,
        pendingAmount: true,
        profitAmount: true,
      },
    })
  }

  groupByDate(where: Prisma.InvestmentWhereInput = {}) {
    return prisma.investment.groupBy({
      by: ['date'],
      where: { ...active, ...where },
      _count: { _all: true },
      _sum: {
        investmentAmount: true,
        givenAmount: true,
        pendingAmount: true,
        profitAmount: true,
      },
      orderBy: { date: 'asc' },
    })
  }

  groupByStatus(where: Prisma.InvestmentWhereInput = {}) {
    return prisma.investment.groupBy({
      by: ['status'],
      where: { ...active, ...where },
      _count: { _all: true },
      _sum: {
        investmentAmount: true,
        givenAmount: true,
        pendingAmount: true,
        profitAmount: true,
      },
    })
  }
}

export const investmentRepository = new InvestmentRepository()
