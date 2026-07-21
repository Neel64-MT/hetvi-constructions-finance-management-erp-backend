import type { LoanRepayment, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

const active: Prisma.LoanRepaymentWhereInput = { deletedAt: null }

export const loanRepaymentInclude = {
  bank: { select: { id: true, name: true } },
} satisfies Prisma.LoanRepaymentInclude

export type LoanRepaymentWithRelations = Prisma.LoanRepaymentGetPayload<{
  include: typeof loanRepaymentInclude
}>

export class LoanRepaymentRepository {
  listByLoanId(
    loanId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<LoanRepaymentWithRelations[]> {
    const client = tx ?? prisma
    return client.loanRepayment.findMany({
      where: { loanId, ...active },
      orderBy: [{ repaymentDate: 'asc' }, { createdAt: 'asc' }],
      include: loanRepaymentInclude,
    })
  }

  findById(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<LoanRepaymentWithRelations | null> {
    const client = tx ?? prisma
    return client.loanRepayment.findFirst({
      where: { id, ...active },
      include: loanRepaymentInclude,
    })
  }

  findByIdRaw(id: string, tx?: Prisma.TransactionClient): Promise<LoanRepayment | null> {
    const client = tx ?? prisma
    return client.loanRepayment.findFirst({ where: { id, ...active } })
  }

  create(
    data: Prisma.LoanRepaymentCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<LoanRepayment> {
    const client = tx ?? prisma
    return client.loanRepayment.create({ data })
  }

  update(
    id: string,
    data: Prisma.LoanRepaymentUpdateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<LoanRepayment> {
    const client = tx ?? prisma
    return client.loanRepayment.update({ where: { id }, data })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<LoanRepayment> {
    const client = tx ?? prisma
    return client.loanRepayment.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }

  softDeleteByLoanId(loanId: string, tx?: Prisma.TransactionClient) {
    const client = tx ?? prisma
    return client.loanRepayment.updateMany({
      where: { loanId, deletedAt: null },
      data: { deletedAt: new Date() },
    })
  }
}

export const loanRepaymentRepository = new LoanRepaymentRepository()
