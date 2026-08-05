import type { Loan, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const active: Prisma.LoanWhereInput = { deletedAt: null }

export const loanInclude = {
  agency: { select: { id: true, name: true } },
  vendor: { select: { id: true, name: true } },
  lenderBank: { select: { id: true, name: true } },
  fundingBank: { select: { id: true, name: true } },
  repayments: {
    where: { deletedAt: null },
    orderBy: [{ repaymentDate: 'asc' as const }, { createdAt: 'asc' as const }],
    include: {
      bank: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.LoanInclude

export type LoanWithRelations = Prisma.LoanGetPayload<{
  include: typeof loanInclude
}>

export class LoanRepository {
  list(
    where: Prisma.LoanWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.LoanOrderByWithRelationInput | Prisma.LoanOrderByWithRelationInput[],
  ) {
    const merged = { ...active, ...where }
    return prisma.$transaction([
      prisma.loan.findMany({
        where: merged,
        skip,
        take,
        orderBy,
        include: {
          agency: { select: { id: true, name: true } },
          vendor: { select: { id: true, name: true } },
          lenderBank: { select: { id: true, name: true } },
          fundingBank: { select: { id: true, name: true } },
        },
      }),
      prisma.loan.count({ where: merged }),
    ])
  }

  findById(id: string, tx?: Prisma.TransactionClient): Promise<LoanWithRelations | null> {
    const client = tx ?? prisma
    return client.loan.findFirst({
      where: { id, ...active },
      include: loanInclude,
    })
  }

  findByIdRaw(id: string, tx?: Prisma.TransactionClient): Promise<Loan | null> {
    const client = tx ?? prisma
    return client.loan.findFirst({ where: { id, ...active } })
  }

  findByReferenceNumber(
    referenceNumber: string,
    excludeId?: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Loan | null> {
    const client = tx ?? prisma
    return client.loan.findFirst({
      where: {
        ...active,
        referenceNumber,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    })
  }

  create(data: Prisma.LoanCreateInput, tx?: Prisma.TransactionClient): Promise<Loan> {
    const client = tx ?? prisma
    return client.loan.create({ data })
  }

  update(
    id: string,
    data: Prisma.LoanUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<Loan> {
    const client = tx ?? prisma
    return client.loan.update({ where: { id }, data })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<Loan> {
    const client = tx ?? prisma
    return client.loan.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }

  countRepayments(loanId: string, tx?: Prisma.TransactionClient): Promise<number> {
    const client = tx ?? prisma
    return client.loanRepayment.count({
      where: { loanId, deletedAt: null },
    })
  }
}

export const loanRepository = new LoanRepository()
