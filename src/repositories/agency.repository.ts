import type { Agency, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const activeOnly: Prisma.AgencyWhereInput = { deletedAt: null }

export type AgencyWithDistrict = Agency & { district: { id: string; name: string } | null }

export class AgencyRepository {
  list(where: Prisma.AgencyWhereInput, skip: number, take: number, orderBy: Prisma.AgencyOrderByWithRelationInput) {
    return prisma.$transaction([
      prisma.agency.findMany({
        where: { ...activeOnly, ...where },
        skip,
        take,
        orderBy,
        include: { district: { select: { id: true, name: true } } },
      }),
      prisma.agency.count({ where: { ...activeOnly, ...where } }),
    ])
  }

  findById(id: string): Promise<AgencyWithDistrict | null> {
    return prisma.agency.findFirst({
      where: { id, ...activeOnly },
      include: { district: { select: { id: true, name: true } } },
    })
  }

  findByDistrictAndName(districtId: string | null | undefined, name: string): Promise<Agency | null> {
    return prisma.agency.findFirst({
      where: {
        ...activeOnly,
        districtId: districtId ?? null,
        name: { equals: name.trim(), mode: 'insensitive' },
      },
    })
  }

  create(data: Prisma.AgencyCreateInput): Promise<AgencyWithDistrict> {
    return prisma.agency.create({
      data,
      include: { district: { select: { id: true, name: true } } },
    })
  }

  update(id: string, data: Prisma.AgencyUpdateInput): Promise<AgencyWithDistrict> {
    return prisma.agency.update({
      where: { id },
      data,
      include: { district: { select: { id: true, name: true } } },
    })
  }

  softDelete(id: string): Promise<Agency> {
    return prisma.agency.update({ where: { id }, data: { deletedAt: new Date(), status: 'inactive' } })
  }
}

export const agencyRepository = new AgencyRepository()
