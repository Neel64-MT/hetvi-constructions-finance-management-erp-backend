import type { PartnerEntry, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const active: Prisma.PartnerEntryWhereInput = { deletedAt: null }

export const partnerEntryInclude = {
  partner: { select: { id: true, name: true } },
} satisfies Prisma.PartnerEntryInclude

export type PartnerEntryWithRelations = Prisma.PartnerEntryGetPayload<{
  include: typeof partnerEntryInclude
}>

export class PartnerEntryRepository {
  findById(id: string): Promise<PartnerEntryWithRelations | null> {
    return prisma.partnerEntry.findFirst({
      where: { id, ...active },
      include: partnerEntryInclude,
    })
  }

  create(
    data: Prisma.PartnerEntryCreateInput | Prisma.PartnerEntryUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<PartnerEntry> {
    const client = tx ?? prisma
    return client.partnerEntry.create({ data })
  }

  findByTransferId(transferId: string, tx?: Prisma.TransactionClient): Promise<PartnerEntry[]> {
    const client = tx ?? prisma
    return client.partnerEntry.findMany({
      where: { transferId, ...active },
      include: partnerEntryInclude,
    })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<PartnerEntry> {
    const client = tx ?? prisma
    return client.partnerEntry.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }
}

export const partnerEntryRepository = new PartnerEntryRepository()
