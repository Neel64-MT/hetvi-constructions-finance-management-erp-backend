import type { Bill, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const active: Prisma.BillWhereInput = { deletedAt: null }

export const billInclude = {
  agency: { select: { id: true, name: true } },
  district: { select: { id: true, name: true } },
  settlements: {
    where: { deletedAt: null },
    orderBy: [{ date: 'asc' as const }, { createdAt: 'asc' as const }],
    include: {
      bank: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.BillInclude

export type BillWithRelations = Prisma.BillGetPayload<{ include: typeof billInclude }>

export class BillRepository {
  list(
    where: Prisma.BillWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.BillOrderByWithRelationInput | Prisma.BillOrderByWithRelationInput[],
  ) {
    const merged = { ...active, ...where }
    return prisma.$transaction([
      prisma.bill.findMany({
        where: merged,
        skip,
        take,
        orderBy,
        include: {
          agency: { select: { id: true, name: true } },
          district: { select: { id: true, name: true } },
        },
      }),
      prisma.bill.count({ where: merged }),
    ])
  }

  findMany(where: Prisma.BillWhereInput = {}) {
    return prisma.bill.findMany({
      where: { ...active, ...where },
      include: {
        agency: { select: { id: true, name: true } },
        district: { select: { id: true, name: true } },
      },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    })
  }

  findById(id: string, tx?: Prisma.TransactionClient): Promise<BillWithRelations | null> {
    const client = tx ?? prisma
    return client.bill.findFirst({
      where: { id, ...active },
      include: billInclude,
    })
  }

  findByIdRaw(id: string, tx?: Prisma.TransactionClient): Promise<Bill | null> {
    const client = tx ?? prisma
    return client.bill.findFirst({ where: { id, ...active } })
  }

  findByBillNumber(billNumber: string, excludeId?: string): Promise<Bill | null> {
    return prisma.bill.findFirst({
      where: {
        ...active,
        billNumber: { equals: billNumber, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    })
  }

  create(data: Prisma.BillCreateInput, tx?: Prisma.TransactionClient): Promise<Bill> {
    const client = tx ?? prisma
    return client.bill.create({ data })
  }

  update(
    id: string,
    data: Prisma.BillUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Bill> {
    const client = tx ?? prisma
    return client.bill.update({ where: { id }, data })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<Bill> {
    const client = tx ?? prisma
    return client.bill.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }

  groupByStatus(where: Prisma.BillWhereInput) {
    return prisma.bill.groupBy({
      by: ['status'],
      where: { ...active, ...where },
      _count: { _all: true },
      _sum: {
        netAmount: true,
        totalAmount: true,
        commissionAmount: true,
        remainingAmount: true,
        initialDueAmount: true,
      },
    })
  }

  groupByAgency(where: Prisma.BillWhereInput) {
    return prisma.bill.groupBy({
      by: ['agencyId'],
      where: { ...active, ...where },
      _count: { _all: true },
      _sum: {
        netAmount: true,
        totalAmount: true,
        commissionAmount: true,
        remainingAmount: true,
        initialDueAmount: true,
      },
    })
  }

  groupSiteNamesByAgency(where: Prisma.BillWhereInput) {
    return prisma.bill.groupBy({
      by: ['agencyId', 'siteName'],
      where: { ...active, ...where },
    })
  }

  groupByDate(where: Prisma.BillWhereInput) {
    return prisma.bill.groupBy({
      by: ['date'],
      where: { ...active, ...where },
      _count: { _all: true },
      _sum: {
        netAmount: true,
        totalAmount: true,
        commissionAmount: true,
        remainingAmount: true,
        initialDueAmount: true,
      },
      orderBy: { date: 'asc' },
    })
  }

  aggregateSums(where: Prisma.BillWhereInput = {}) {
    return prisma.bill.aggregate({
      where: { ...active, ...where },
      _count: { _all: true },
      _sum: {
        netAmount: true,
        totalAmount: true,
        commissionAmount: true,
        remainingAmount: true,
        initialDueAmount: true,
        tdsAmount: true,
      },
    })
  }
}

export const billRepository = new BillRepository()
