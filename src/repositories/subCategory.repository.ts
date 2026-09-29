import type { SubCategory, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const activeOnly: Prisma.SubCategoryWhereInput = { deletedAt: null }

export type SubCategoryWithCategory = SubCategory & { category: { id: string; name: string } }

export class SubCategoryRepository {
  list(
    where: Prisma.SubCategoryWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.SubCategoryOrderByWithRelationInput,
  ) {
    return prisma.$transaction([
      prisma.subCategory.findMany({
        where: { ...activeOnly, ...where },
        skip,
        take,
        orderBy,
        include: { category: { select: { id: true, name: true } } },
      }),
      prisma.subCategory.count({ where: { ...activeOnly, ...where } }),
    ])
  }

  findById(id: string): Promise<SubCategoryWithCategory | null> {
    return prisma.subCategory.findFirst({
      where: { id, ...activeOnly },
      include: { category: { select: { id: true, name: true } } },
    })
  }

  findByCategoryAndName(categoryId: string, name: string): Promise<SubCategory | null> {
    return prisma.subCategory.findFirst({
      where: {
        ...activeOnly,
        categoryId,
        name: { equals: name.trim(), mode: 'insensitive' },
      },
    })
  }

  create(data: Prisma.SubCategoryCreateInput): Promise<SubCategoryWithCategory> {
    return prisma.subCategory.create({
      data,
      include: { category: { select: { id: true, name: true } } },
    })
  }

  update(id: string, data: Prisma.SubCategoryUpdateInput): Promise<SubCategoryWithCategory> {
    return prisma.subCategory.update({
      where: { id },
      data,
      include: { category: { select: { id: true, name: true } } },
    })
  }

  softDelete(id: string): Promise<SubCategory> {
    return prisma.subCategory.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'inactive' },
    })
  }
}

export const subCategoryRepository = new SubCategoryRepository()
