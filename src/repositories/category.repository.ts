import type { Category, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const activeOnly: Prisma.CategoryWhereInput = { deletedAt: null }

export class CategoryRepository {
  list(where: Prisma.CategoryWhereInput, skip: number, take: number, orderBy: Prisma.CategoryOrderByWithRelationInput) {
    return prisma.$transaction([
      prisma.category.findMany({ where: { ...activeOnly, ...where }, skip, take, orderBy }),
      prisma.category.count({ where: { ...activeOnly, ...where } }),
    ])
  }

  findById(id: string): Promise<Category | null> {
    return prisma.category.findFirst({ where: { id, ...activeOnly } })
  }

  findByNameInsensitive(name: string): Promise<Category | null> {
    return prisma.category.findFirst({
      where: { ...activeOnly, name: { equals: name.trim(), mode: 'insensitive' } },
    })
  }

  create(data: Prisma.CategoryCreateInput): Promise<Category> {
    return prisma.category.create({ data })
  }

  update(id: string, data: Prisma.CategoryUpdateInput): Promise<Category> {
    return prisma.category.update({ where: { id }, data })
  }

  softDelete(id: string): Promise<Category> {
    return prisma.category.update({ where: { id }, data: { deletedAt: new Date(), status: 'inactive' } })
  }
}

export const categoryRepository = new CategoryRepository()
