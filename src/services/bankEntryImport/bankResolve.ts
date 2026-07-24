import { prisma } from '../../database/prisma.client.js'

export async function resolveBankIdForAlias(alias: string): Promise<string | null> {
  const key = alias.trim().toLowerCase()
  if (!key) return null
  const mapped = await prisma.bankTypeAlias.findUnique({ where: { alias: key } })
  if (mapped) {
    const bank = await prisma.bank.findFirst({
      where: { id: mapped.bankId, deletedAt: null, status: 'active' },
      select: { id: true },
    })
    return bank?.id ?? null
  }
  const bank = await prisma.bank.findFirst({
    where: {
      deletedAt: null,
      status: 'active',
      name: { equals: alias.trim(), mode: 'insensitive' },
    },
    select: { id: true },
  })
  return bank?.id ?? null
}

export async function upsertBankTypeAlias(alias: string, bankId: string) {
  const key = alias.trim().toLowerCase()
  return prisma.bankTypeAlias.upsert({
    where: { alias: key },
    create: { alias: key, bankId },
    update: { bankId },
  })
}

export async function loadBankResolutionMaps() {
  const [banks, aliases] = await Promise.all([
    prisma.bank.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, status: true },
    }),
    prisma.bankTypeAlias.findMany({ select: { alias: true, bankId: true } }),
  ])
  const banksByName = new Map(
    banks.map((b) => [b.name.trim().toLowerCase(), b] as const),
  )
  const aliasesByName = new Map(aliases.map((a) => [a.alias.toLowerCase(), a.bankId] as const))
  return { banksByName, aliasesByName }
}
