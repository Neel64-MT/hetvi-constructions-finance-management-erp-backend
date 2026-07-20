import type { Bank, EntityStatus, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export type BankRecord = Bank

export class BankRepository {
  list(where: Prisma.BankWhereInput, skip: number, take: number, orderBy: Prisma.BankOrderByWithRelationInput) {
    return prisma.$transaction([
      prisma.bank.findMany({ where, skip, take, orderBy }),
      prisma.bank.count({ where }),
    ])
  }

  findById(id: string): Promise<Bank | null> {
    return prisma.bank.findUnique({ where: { id } })
  }

  findByName(name: string): Promise<Bank | null> {
    return prisma.bank.findUnique({ where: { name } })
  }

  create(data: Prisma.BankCreateInput): Promise<Bank> {
    return prisma.bank.create({ data })
  }

  update(id: string, data: Prisma.BankUpdateInput): Promise<Bank> {
    return prisma.bank.update({ where: { id }, data })
  }

  delete(id: string): Promise<Bank> {
    return prisma.bank.delete({ where: { id } })
  }

  updateStatus(id: string, status: EntityStatus): Promise<Bank> {
    return prisma.bank.update({ where: { id }, data: { status } })
  }
}

export const bankRepository = new BankRepository()
