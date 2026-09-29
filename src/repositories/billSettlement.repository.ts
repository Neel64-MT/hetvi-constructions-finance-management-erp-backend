import type { BillSettlement, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const active: Prisma.BillSettlementWhereInput = { deletedAt: null }

export const settlementInclude = {
  bank: { select: { id: true, name: true } },
} satisfies Prisma.BillSettlementInclude

export type SettlementWithRelations = Prisma.BillSettlementGetPayload<{
  include: typeof settlementInclude
}>

export class BillSettlementRepository {
  listByBillId(billId: string, tx?: Prisma.TransactionClient): Promise<SettlementWithRelations[]> {
    const client = tx ?? prisma
    return client.billSettlement.findMany({
      where: { billId, ...active },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      include: settlementInclude,
    })
  }

  findById(id: string, tx?: Prisma.TransactionClient): Promise<SettlementWithRelations | null> {
    const client = tx ?? prisma
    return client.billSettlement.findFirst({
      where: { id, ...active },
      include: settlementInclude,
    })
  }

  findByIdRaw(id: string, tx?: Prisma.TransactionClient): Promise<BillSettlement | null> {
    const client = tx ?? prisma
    return client.billSettlement.findFirst({ where: { id, ...active } })
  }

  settledTotal(billId: string, tx?: Prisma.TransactionClient): Promise<number> {
    const client = tx ?? prisma
    return client.billSettlement
      .aggregate({
        where: { billId, ...active },
        _sum: { amount: true },
      })
      .then((r) => (r._sum.amount ? r._sum.amount.toNumber() : 0))
  }

  create(
    data: Prisma.BillSettlementCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<BillSettlement> {
    const client = tx ?? prisma
    return client.billSettlement.create({ data })
  }

  update(
    id: string,
    data: Prisma.BillSettlementUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<BillSettlement> {
    const client = tx ?? prisma
    return client.billSettlement.update({ where: { id }, data })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<BillSettlement> {
    const client = tx ?? prisma
    return client.billSettlement.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }

  softDeleteByBillId(billId: string, tx?: Prisma.TransactionClient) {
    const client = tx ?? prisma
    return client.billSettlement.updateMany({
      where: { billId, deletedAt: null },
      data: { deletedAt: new Date() },
    })
  }
}

export const billSettlementRepository = new BillSettlementRepository()
