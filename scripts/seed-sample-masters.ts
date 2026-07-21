/**
 * One-off sample masters for local/dev.
 * Creates: District, Agency, Bank, Category, Sub Category.
 * Skips: Income category and any income ledger entries.
 */
import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { syncDatabaseUrlFromEnv } from '../src/config/databaseUrl.js'

syncDatabaseUrlFromEnv()

const prisma = new PrismaClient()

async function upsertDistrict(name: string) {
  const existing = await prisma.district.findFirst({
    where: { deletedAt: null, name: { equals: name, mode: 'insensitive' } },
  })
  if (existing) return existing
  return prisma.district.create({
    data: { name, status: 'active' },
  })
}

async function upsertAgency(name: string, districtId: string) {
  const existing = await prisma.agency.findFirst({
    where: {
      deletedAt: null,
      districtId,
      name: { equals: name, mode: 'insensitive' },
    },
  })
  if (existing) return existing
  return prisma.agency.create({
    data: { name, districtId, status: 'active' },
  })
}

async function upsertBank(input: {
  name: string
  accountName: string
  accountNumber: string
  ifsc: string
  branchAddress: string
  openingBalance: number
}) {
  const existing = await prisma.bank.findFirst({
    where: { deletedAt: null, name: { equals: input.name, mode: 'insensitive' } },
  })
  if (existing) return existing
  return prisma.bank.create({
    data: {
      name: input.name,
      accountName: input.accountName,
      accountNumber: input.accountNumber,
      ifsc: input.ifsc,
      branchAddress: input.branchAddress,
      openingBalance: input.openingBalance,
      status: 'active',
      notes: 'Sample master seed',
    },
  })
}

async function upsertCategory(name: string) {
  const existing = await prisma.category.findFirst({
    where: { deletedAt: null, name: { equals: name, mode: 'insensitive' } },
  })
  if (existing) return existing
  return prisma.category.create({
    data: { name, status: 'active' },
  })
}

async function upsertSubCategory(name: string, categoryId: string) {
  const existing = await prisma.subCategory.findFirst({
    where: {
      deletedAt: null,
      categoryId,
      name: { equals: name, mode: 'insensitive' },
    },
  })
  if (existing) return existing
  return prisma.subCategory.create({
    data: { name, categoryId, status: 'active' },
  })
}

async function main() {
  // Explicitly do NOT create an "Income" category or income entries.

  const district = await upsertDistrict('Ahmedabad')
  const agency = await upsertAgency('Hetvi Constructions', district.id)
  const bank = await upsertBank({
    name: 'HDFC Current',
    accountName: 'Hetvi Constructions Pvt Ltd',
    accountNumber: '50200012345678',
    ifsc: 'HDFC0001234',
    branchAddress: 'SG Highway, Ahmedabad',
    openingBalance: 100000,
  })

  // Expense-oriented masters only (no Income category)
  const expenseCategory = await upsertCategory('Expense')
  const workCategory = await upsertCategory('Work')
  const expenseSub = await upsertSubCategory('Office Expense', expenseCategory.id)
  const layingSub = await upsertSubCategory('Cable Laying', workCategory.id)

  console.log(
    JSON.stringify(
      {
        skipped: ['Income category', 'Income ledger entries'],
        created: {
          district: { id: district.id, name: district.name },
          agency: { id: agency.id, name: agency.name, districtId: agency.districtId },
          bank: { id: bank.id, name: bank.name },
          categories: [
            { id: expenseCategory.id, name: expenseCategory.name },
            { id: workCategory.id, name: workCategory.name },
          ],
          subCategories: [
            { id: expenseSub.id, name: expenseSub.name, categoryId: expenseSub.categoryId },
            { id: layingSub.id, name: layingSub.name, categoryId: layingSub.categoryId },
          ],
        },
      },
      null,
      2,
    ),
  )
}

main()
  .catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
