import type { BankEntry, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const active: Prisma.BankEntryWhereInput = { deletedAt: null }

export const bankEntryInclude = {
  bank: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  entrySubCategories: {
    include: { subCategory: { select: { id: true, name: true } } },
  },
  agency: { select: { id: true, name: true } },
  district: { select: { id: true, name: true } },
  vendor: { select: { id: true, name: true } },
  site: { select: { id: true, name: true } },
  refSite: { select: { id: true, name: true } },
} satisfies Prisma.BankEntryInclude

export type BankEntryWithRelations = Prisma.BankEntryGetPayload<{ include: typeof bankEntryInclude }>

export class BankEntryRepository {
  list(
    where: Prisma.BankEntryWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.BankEntryOrderByWithRelationInput | Prisma.BankEntryOrderByWithRelationInput[],
  ) {
    const merged = { ...active, ...where }
    return prisma.$transaction([
      prisma.bankEntry.findMany({
        where: merged,
        skip,
        take,
        orderBy,
        include: bankEntryInclude,
      }),
      prisma.bankEntry.count({ where: merged }),
    ])
  }

  findById(id: string): Promise<BankEntryWithRelations | null> {
    return prisma.bankEntry.findFirst({
      where: { id, ...active },
      include: bankEntryInclude,
    })
  }

  findByIdRaw(id: string): Promise<BankEntry | null> {
    return prisma.bankEntry.findFirst({ where: { id, ...active } })
  }

  count(where: Prisma.BankEntryWhereInput = {}) {
    return prisma.bankEntry.count({ where: { ...active, ...where } })
  }

  hasAnyForBank(bankId: string): Promise<boolean> {
    return prisma.bankEntry
      .findFirst({ where: { bankId, ...active }, select: { id: true } })
      .then((r) => r != null)
  }

  create(
    data: Prisma.BankEntryCreateInput | Prisma.BankEntryUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<BankEntry> {
    const client = tx ?? prisma
    return client.bankEntry.create({ data })
  }

  update(
    id: string,
    data: Prisma.BankEntryUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<BankEntry> {
    const client = tx ?? prisma
    return client.bankEntry.update({ where: { id }, data })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<BankEntry> {
    const client = tx ?? prisma
    return client.bankEntry.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }
}

export const bankEntryRepository = new BankEntryRepository()
