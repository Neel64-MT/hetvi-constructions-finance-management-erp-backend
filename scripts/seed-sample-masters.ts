/**
 * One-off sample masters for local/dev.
 * Creates: District, Agency, Bank, Category, Sub Category, Investor, Investment.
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
  ccLimit?: number
}) {
  const existing = await prisma.bank.findFirst({
    where: { deletedAt: null, name: { equals: input.name, mode: 'insensitive' } },
  })
  if (existing) {
    // Opening balance is the base of every running-balance snapshot, so it can only be
    // reseeded while the bank has no ledger entries.
    const entryCount = await prisma.bankEntry.count({
      where: { bankId: existing.id, deletedAt: null },
    })
    return prisma.bank.update({
      where: { id: existing.id },
      data: {
        accountName: input.accountName,
        accountNumber: input.accountNumber,
        ifsc: input.ifsc,
        branchAddress: input.branchAddress,
        ...(entryCount === 0 ? { openingBalance: input.openingBalance } : {}),
        ccLimit: input.ccLimit ?? 0,
      },
    })
  }
  return prisma.bank.create({
    data: {
      name: input.name,
      accountName: input.accountName,
      accountNumber: input.accountNumber,
      ifsc: input.ifsc,
      branchAddress: input.branchAddress,
      openingBalance: input.openingBalance,
      ccLimit: input.ccLimit ?? 0,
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

async function upsertInvestor(input: {
  name: string
  phone: string
  email?: string
}) {
  const existing = await prisma.investor.findFirst({
    where: {
      deletedAt: null,
      phone: input.phone,
    },
  })
  if (existing) {
    return prisma.investor.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        email: input.email ?? null,
        status: 'active',
      },
    })
  }
  return prisma.investor.create({
    data: {
      name: input.name,
      phone: input.phone,
      email: input.email ?? null,
      status: 'active',
    },
  })
}

async function upsertInvestment(input: {
  investorId: string
  bankId: string | null
  investmentAmount: number
  givenAmount: number
  tentativeDealPercent: number
  fundingMode: 'bank' | 'cash'
  status: 'active' | 'completed' | 'profit_running'
  notes: string
  date: string
}) {
  const existing = await prisma.investment.findFirst({
    where: {
      deletedAt: null,
      investorId: input.investorId,
      notes: { equals: input.notes, mode: 'insensitive' },
    },
  })
  const pendingAmount = Math.max(0, input.investmentAmount - input.givenAmount)
  const profitAmount =
    input.status === 'profit_running'
      ? Math.max(0, input.givenAmount - input.investmentAmount)
      : 0
  const profitPercent =
    input.investmentAmount > 0 ? (profitAmount / input.investmentAmount) * 100 : 0
  const data = {
    investmentAmount: input.investmentAmount,
    tentativeDealPercent: input.tentativeDealPercent,
    givenAmount: input.givenAmount,
    pendingAmount,
    profitAmount,
    profitPercent,
    status: input.status,
    fundingMode: input.fundingMode,
    notes: input.notes,
    date: new Date(input.date),
  }
  if (existing) {
    return prisma.investment.update({
      where: { id: existing.id },
      data: {
        ...data,
        bank:
          input.fundingMode === 'bank' && input.bankId
            ? { connect: { id: input.bankId } }
            : { disconnect: true },
      },
    })
  }
  return prisma.investment.create({
    data: {
      investor: { connect: { id: input.investorId } },
      ...data,
      bank:
        input.fundingMode === 'bank' && input.bankId
          ? { connect: { id: input.bankId } }
          : undefined,
    },
  })
}

async function main() {
  // Explicitly do NOT create an "Income" category or income entries.

  const district = await upsertDistrict('Ahmedabad')
  const agency = await upsertAgency('Hetvi Constructions', district.id)
  const banks = await Promise.all([
    upsertBank({
      name: 'HDFC Current',
      accountName: 'Hetvi Constructions Pvt Ltd',
      accountNumber: '50200012345678',
      ifsc: 'HDFC0001234',
      branchAddress: 'SG Highway, Ahmedabad',
      openingBalance: 100000,
    }),
    upsertBank({
      name: 'SBI Beed',
      accountName: 'Hetvi Constructions Pvt Ltd',
      accountNumber: '302000987654',
      ifsc: 'SBIN0005678',
      branchAddress: 'Main Road, Beed, Maharashtra 431122',
      openingBalance: 640000,
      ccLimit: 250000,
    }),
    upsertBank({
      name: 'ICICI Jalna',
      accountName: 'Hetvi Constructions Pvt Ltd',
      accountNumber: '110000456789',
      ifsc: 'ICIC0009012',
      branchAddress: 'Station Road, Jalna, Maharashtra 431203',
      openingBalance: 380000,
      ccLimit: 500000,
    }),
  ])

  // Expense-oriented masters only (no Income category)
  const expenseCategory = await upsertCategory('Expense')
  const workCategory = await upsertCategory('Work')
  const expenseSub = await upsertSubCategory('Office Expense', expenseCategory.id)
  const layingSub = await upsertSubCategory('Cable Laying', workCategory.id)

  const hdfc = banks.find((b) => b.name === 'HDFC Current')
  const sbi = banks.find((b) => b.name === 'SBI Beed')
  if (!hdfc || !sbi) {
    throw new Error('Expected HDFC Current and SBI Beed banks before seeding investments')
  }

  const investorRows = await Promise.all([
    upsertInvestor({
      name: 'Rajesh Deshmukh',
      phone: '9876543210',
      email: 'rajesh.deshmukh@email.com',
    }),
    upsertInvestor({
      name: 'Priya Sharma',
      phone: '9876543211',
      email: 'priya.sharma@email.com',
    }),
    upsertInvestor({
      name: 'Amit Kulkarni',
      phone: '9876543212',
      email: 'amit.kulkarni@email.com',
    }),
    upsertInvestor({
      name: 'Sneha Patil',
      phone: '9876543213',
      email: 'sneha.patil@email.com',
    }),
  ])

  const investmentRows = await Promise.all([
    upsertInvestment({
      investorId: investorRows[0].id,
      bankId: hdfc.id,
      investmentAmount: 100000,
      givenAmount: 75000,
      tentativeDealPercent: 18,
      fundingMode: 'bank',
      status: 'active',
      notes: 'First round — Aurangabad corridor',
      date: '2026-01-15',
    }),
    upsertInvestment({
      investorId: investorRows[1].id,
      bankId: sbi.id,
      investmentAmount: 250000,
      givenAmount: 250000,
      tentativeDealPercent: 15,
      fundingMode: 'bank',
      status: 'completed',
      notes: 'Beed pipeline investment',
      date: '2026-01-08',
    }),
    upsertInvestment({
      investorId: investorRows[2].id,
      bankId: null,
      investmentAmount: 100000,
      givenAmount: 100000,
      tentativeDealPercent: 20,
      fundingMode: 'cash',
      status: 'profit_running',
      notes: 'Jalna site partnership',
      date: '2025-12-01',
    }),
    upsertInvestment({
      investorId: investorRows[3].id,
      bankId: null,
      investmentAmount: 50000,
      givenAmount: 35000,
      tentativeDealPercent: 12,
      fundingMode: 'cash',
      status: 'active',
      notes: 'Latur camp seed capital',
      date: '2026-07-01',
    }),
  ])

  console.log(
    JSON.stringify(
      {
        skipped: ['Income category', 'Income ledger entries'],
        created: {
          district: { id: district.id, name: district.name },
          agency: { id: agency.id, name: agency.name, districtId: agency.districtId },
          banks: banks.map((bank) => ({ id: bank.id, name: bank.name })),
          categories: [
            { id: expenseCategory.id, name: expenseCategory.name },
            { id: workCategory.id, name: workCategory.name },
          ],
          subCategories: [
            { id: expenseSub.id, name: expenseSub.name, categoryId: expenseSub.categoryId },
            { id: layingSub.id, name: layingSub.name, categoryId: layingSub.categoryId },
          ],
          investors: investorRows.map((row) => ({ id: row.id, name: row.name })),
          investments: investmentRows.map((row) => ({
            id: row.id,
            investorId: row.investorId,
            investmentAmount: row.investmentAmount.toString(),
            notes: row.notes,
          })),
          capitalAccountPreview: investorRows.map((investor) => {
            const total = investmentRows
              .filter((inv) => inv.investorId === investor.id)
              .reduce((sum, inv) => sum + Number(inv.investmentAmount), 0)
            return { investor: investor.name, capital: total }
          }),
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
