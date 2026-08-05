import type { Prisma } from '@prisma/client'

export function buildBankEntryOrderBy(
  sortBy: string,
  sortOrder: 'asc' | 'desc',
): Prisma.BankEntryOrderByWithRelationInput {
  return { [sortBy]: sortOrder }
}

export function buildCashEntryOrderBy(
  sortBy: string,
  sortOrder: 'asc' | 'desc',
): Prisma.CashEntryOrderByWithRelationInput {
  if (sortBy === 'site') {
    return { site: { name: sortOrder } }
  }
  return { [sortBy]: sortOrder }
}
