import type { Partner, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const activeOnly: Prisma.PartnerWhereInput = { deletedAt: null }

export class PartnerRepository {
  list(where: Prisma.PartnerWhereInput, skip: number, take: number, orderBy: Prisma.PartnerOrderByWithRelationInput) {
    return prisma.$transaction([
      prisma.partner.findMany({ where: { ...activeOnly, ...where }, skip, take, orderBy }),
      prisma.partner.count({ where: { ...activeOnly, ...where } }),
    ])
  }

  findById(id: string): Promise<Partner | null> {
    return prisma.partner.findFirst({ where: { id, ...activeOnly } })
  }

  findByNameInsensitive(name: string): Promise<Partner | null> {
    return prisma.partner.findFirst({
      where: { ...activeOnly, name: { equals: name.trim(), mode: 'insensitive' } },
    })
  }

  create(data: Prisma.PartnerCreateInput): Promise<Partner> {
    return prisma.partner.create({ data })
  }

  update(id: string, data: Prisma.PartnerUpdateInput): Promise<Partner> {
    return prisma.partner.update({ where: { id }, data })
  }

  softDelete(id: string): Promise<Partner> {
    return prisma.partner.update({ where: { id }, data: { deletedAt: new Date(), status: 'inactive' } })
  }
}

export const partnerRepository = new PartnerRepository()
