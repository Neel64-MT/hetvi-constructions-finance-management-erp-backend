import type { FinanceTransfer, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export class FinanceTransferRepository {
  create(data: Prisma.FinanceTransferCreateInput, tx?: Prisma.TransactionClient): Promise<FinanceTransfer> {
    const client = tx ?? prisma
    return client.financeTransfer.create({ data })
  }

  findById(id: string): Promise<FinanceTransfer | null> {
    return prisma.financeTransfer.findUnique({ where: { id } })
  }
}

export const financeTransferRepository = new FinanceTransferRepository()
