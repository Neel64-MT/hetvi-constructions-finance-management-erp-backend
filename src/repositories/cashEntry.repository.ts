import type { CashEntry, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const active: Prisma.CashEntryWhereInput = { deletedAt: null }

export const cashEntryInclude = {
  category: { select: { id: true, name: true } },
  entrySubCategories: {
    include: { subCategory: { select: { id: true, name: true } } },
  },
  agency: { select: { id: true, name: true } },
  district: { select: { id: true, name: true } },
  site: { select: { id: true, name: true } },
  refSite: { select: { id: true, name: true } },
  vendor: { select: { id: true, name: true } },
  paymentByEmployee: { select: { id: true, name: true } },
} satisfies Prisma.CashEntryInclude

export type CashEntryWithRelations = Prisma.CashEntryGetPayload<{ include: typeof cashEntryInclude }>

export class CashEntryRepository {
  list(
    where: Prisma.CashEntryWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.CashEntryOrderByWithRelationInput | Prisma.CashEntryOrderByWithRelationInput[],
  ) {
    const merged = { ...active, ...where }
    return prisma.$transaction([
      prisma.cashEntry.findMany({
        where: merged,
        skip,
        take,
        orderBy,
        include: cashEntryInclude,
      }),
      prisma.cashEntry.count({ where: merged }),
    ])
  }

  findById(id: string): Promise<CashEntryWithRelations | null> {
    return prisma.cashEntry.findFirst({
      where: { id, ...active },
      include: cashEntryInclude,
    })
  }

  findByIdRaw(id: string): Promise<CashEntry | null> {
    return prisma.cashEntry.findFirst({ where: { id, ...active } })
  }

  count(where: Prisma.CashEntryWhereInput = {}) {
    return prisma.cashEntry.count({ where: { ...active, ...where } })
  }

  hasAny(): Promise<boolean> {
    return prisma.cashEntry
      .findFirst({ where: active, select: { id: true } })
      .then((r) => r != null)
  }

  create(
    data: Prisma.CashEntryCreateInput | Prisma.CashEntryUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<CashEntry> {
    const client = tx ?? prisma
    return client.cashEntry.create({ data })
  }

  update(
    id: string,
    data: Prisma.CashEntryUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<CashEntry> {
    const client = tx ?? prisma
    return client.cashEntry.update({ where: { id }, data })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<CashEntry> {
    const client = tx ?? prisma
    return client.cashEntry.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }
}

export const cashEntryRepository = new CashEntryRepository()
