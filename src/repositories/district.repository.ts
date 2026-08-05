import type { District, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const activeOnly: Prisma.DistrictWhereInput = { deletedAt: null }

export class DistrictRepository {
  list(where: Prisma.DistrictWhereInput, skip: number, take: number, orderBy: Prisma.DistrictOrderByWithRelationInput) {
    return prisma.$transaction([
      prisma.district.findMany({ where: { ...activeOnly, ...where }, skip, take, orderBy }),
      prisma.district.count({ where: { ...activeOnly, ...where } }),
    ])
  }

  findById(id: string): Promise<District | null> {
    return prisma.district.findFirst({ where: { id, ...activeOnly } })
  }

  findByNameInsensitive(name: string): Promise<District | null> {
    return prisma.district.findFirst({
      where: { ...activeOnly, name: { equals: name.trim(), mode: 'insensitive' } },
    })
  }

  create(data: Prisma.DistrictCreateInput): Promise<District> {
    return prisma.district.create({ data })
  }

  update(id: string, data: Prisma.DistrictUpdateInput): Promise<District> {
    return prisma.district.update({ where: { id }, data })
  }

  softDelete(id: string): Promise<District> {
    return prisma.district.update({ where: { id }, data: { deletedAt: new Date(), status: 'inactive' } })
  }
}

export const districtRepository = new DistrictRepository()
