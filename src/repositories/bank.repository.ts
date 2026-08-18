import type { Bank, EntityStatus, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const notDeleted: Prisma.BankWhereInput = { deletedAt: null }

export type BankRecord = Bank

export class BankRepository {
  list(where: Prisma.BankWhereInput, skip: number, take: number, orderBy: Prisma.BankOrderByWithRelationInput) {
    return prisma.$transaction([
      prisma.bank.findMany({ where: { ...notDeleted, ...where }, skip, take, orderBy }),
      prisma.bank.count({ where: { ...notDeleted, ...where } }),
    ])
  }

  findById(id: string): Promise<Bank | null> {
    return prisma.bank.findFirst({ where: { id, ...notDeleted } })
  }

  findByName(name: string): Promise<Bank | null> {
    return prisma.bank.findFirst({
      where: { ...notDeleted, name: { equals: name.trim(), mode: 'insensitive' } },
    })
  }

  create(data: Prisma.BankCreateInput): Promise<Bank> {
    return prisma.bank.create({ data })
  }

  update(id: string, data: Prisma.BankUpdateInput): Promise<Bank> {
    return prisma.bank.update({ where: { id }, data })
  }

  softDelete(id: string): Promise<Bank> {
    return prisma.bank.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'inactive' },
    })
  }

  updateStatus(id: string, status: EntityStatus): Promise<Bank> {
    return prisma.bank.update({ where: { id }, data: { status } })
  }
}

export const bankRepository = new BankRepository()
