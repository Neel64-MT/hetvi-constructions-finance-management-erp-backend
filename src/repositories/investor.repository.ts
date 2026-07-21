import type { Investor, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'
import { phoneMatchKey } from '../shared/finance/investmentDto.js'

const active: Prisma.InvestorWhereInput = { deletedAt: null }

export class InvestorRepository {
  list(
    where: Prisma.InvestorWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.InvestorOrderByWithRelationInput | Prisma.InvestorOrderByWithRelationInput[],
  ) {
    const merged = { ...active, ...where }
    return prisma.$transaction([
      prisma.investor.findMany({
        where: merged,
        skip,
        take,
        orderBy,
      }),
      prisma.investor.count({ where: merged }),
    ])
  }

  findById(id: string, tx?: Prisma.TransactionClient): Promise<Investor | null> {
    const client = tx ?? prisma
    return client.investor.findFirst({ where: { id, ...active } })
  }

  async findByPhoneKey(phoneKey: string, excludeId?: string): Promise<Investor | null> {
    const candidates = await prisma.investor.findMany({
      where: {
        ...active,
        ...(excludeId ? { id: { not: excludeId } } : {}),
        phone: { contains: phoneKey },
      },
      take: 50,
    })
    return candidates.find((c) => phoneMatchKey(c.phone) === phoneKey) ?? null
  }

  findByEmail(email: string, excludeId?: string): Promise<Investor | null> {
    return prisma.investor.findFirst({
      where: {
        ...active,
        email: { equals: email, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    })
  }

  countActiveInvestments(investorId: string): Promise<number> {
    return prisma.investment.count({
      where: { investorId, deletedAt: null },
    })
  }

  create(data: Prisma.InvestorCreateInput, tx?: Prisma.TransactionClient): Promise<Investor> {
    const client = tx ?? prisma
    return client.investor.create({ data })
  }

  update(
    id: string,
    data: Prisma.InvestorUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Investor> {
    const client = tx ?? prisma
    return client.investor.update({ where: { id }, data })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<Investor> {
    const client = tx ?? prisma
    return client.investor.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }
}

export const investorRepository = new InvestorRepository()
