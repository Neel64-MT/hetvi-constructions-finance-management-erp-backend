import type { SecondarySite, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const activeOnly: Prisma.SecondarySiteWhereInput = { deletedAt: null }

export class SecondarySiteRepository {
  list(
    where: Prisma.SecondarySiteWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.SecondarySiteOrderByWithRelationInput,
  ) {
    return prisma.$transaction([
      prisma.secondarySite.findMany({
        where: { ...activeOnly, ...where },
        skip,
        take,
        orderBy,
        include: { site: { select: { id: true, name: true } } },
      }),
      prisma.secondarySite.count({ where: { ...activeOnly, ...where } }),
    ])
  }

  findById(id: string) {
    return prisma.secondarySite.findFirst({
      where: { id, ...activeOnly },
      include: { site: { select: { id: true, name: true } } },
    })
  }

  findBySiteAndName(siteId: string, name: string) {
    return prisma.secondarySite.findFirst({
      where: {
        ...activeOnly,
        siteId,
        name: { equals: name.trim(), mode: 'insensitive' },
      },
    })
  }

  create(data: Prisma.SecondarySiteCreateInput) {
    return prisma.secondarySite.create({ data })
  }

  update(id: string, data: Prisma.SecondarySiteUpdateInput) {
    return prisma.secondarySite.update({ where: { id }, data })
  }

  softDelete(id: string) {
    return prisma.secondarySite.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'inactive' },
    })
  }

  countCashEntryRefs(id: string) {
    return prisma.cashEntry.count({ where: { refSiteId: id, deletedAt: null } })
  }

  countBankEntryRefs(id: string) {
    return prisma.bankEntry.count({ where: { refSiteId: id, deletedAt: null } })
  }
}

export const secondarySiteRepository = new SecondarySiteRepository()

export type SecondarySiteWithSite = SecondarySite & {
  site: { id: string; name: string }
}
