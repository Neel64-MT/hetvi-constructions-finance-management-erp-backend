import type { Prisma } from '@prisma/client'
import { prisma } from '../../database/prisma.client.js'
import { decimalToNumber, parseDateOnly, round2 } from '../../shared/finance/money.js'
import { openingBalanceService } from '../openingBalance.service.js'
import { aggregatePeriodByEntryType } from '../finance/periodSummary.js'

export interface DashboardReportLineDto {
  id?: string
  name: string
  value: number
  siteId?: string
  categoryId?: string
}

export interface DashboardReportSectionDto {
  title: string
  lines: DashboardReportLineDto[]
  total: number
}

export interface DashboardPnlDto {
  incomeBySite: DashboardReportLineDto[]
  expenseBySite: DashboardReportLineDto[]
  totalIncome: number
  totalExpense: number
  profit: number
}

export interface DashboardBalanceSheetDto {
  capital: DashboardReportSectionDto
  bankLoans: DashboardReportSectionDto
  partyLoans: DashboardReportSectionDto
  profit: number
  totalLiabilities: number
  fixedAssets: DashboardReportSectionDto
  balances: DashboardReportSectionDto
  loansGiven: DashboardReportSectionDto
  totalAssets: number
  balanced: boolean
  difference: number
}

export const PNL_UNASSIGNED_SITE_ID = '__pnl_unassigned_site__'
export const PNL_UNASSIGNED_SITE_NAME = 'Unassigned'
/** Synthetic expense line: bill commission attributed by site name. */
export const PNL_MISCELLANEOUS_ID = '__pnl_miscellaneous__'
export const PNL_MISCELLANEOUS_NAME = 'Miscellaneous'

type DateRange = { fromDate: string; toDate: string }
type SiteRef = { id: string; name: string }

function isCommissionCategoryName(name: string | null | undefined): boolean {
  return (name ?? '').trim().toLowerCase() === 'commission'
}

function dateRangeWhere(range: DateRange): Prisma.DateTimeFilter {
  return {
    gte: parseDateOnly(range.fromDate),
    lte: parseDateOnly(range.toDate),
  }
}

function operatingLedgerWhere(range: DateRange): Prisma.CashEntryWhereInput {
  return {
    deletedAt: null,
    entryClass: 'operating',
    source: { notIn: ['loan', 'investment'] },
    date: dateRangeWhere(range),
  }
}

function sectionTotal(lines: DashboardReportLineDto[]): number {
  return round2(lines.reduce((sum, line) => sum + line.value, 0))
}

function normSiteName(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * Sum bill commission in range, attributed to site via Bill.siteName ↔ Site.name.
 * Unmatched / blank site names go to Unassigned.
 */
async function billCommissionBySiteId(
  range: DateRange,
  sites: SiteRef[],
): Promise<Map<string, number>> {
  const bills = await prisma.bill.findMany({
    where: {
      deletedAt: null,
      date: dateRangeWhere(range),
      commissionAmount: { gt: 0 },
    },
    select: { siteName: true, commissionAmount: true },
  })

  const siteIdByName = new Map(sites.map((s) => [normSiteName(s.name), s.id]))
  const totals = new Map<string, number>()

  for (const bill of bills) {
    const raw = (bill.siteName ?? '').trim()
    const siteKey =
      raw && siteIdByName.has(normSiteName(raw))
        ? siteIdByName.get(normSiteName(raw))!
        : PNL_UNASSIGNED_SITE_ID
    const amount = decimalToNumber(bill.commissionAmount)
    totals.set(siteKey, round2((totals.get(siteKey) ?? 0) + amount))
  }

  return totals
}

async function billCommissionForSite(
  range: DateRange,
  siteId: string,
  sites: SiteRef[],
): Promise<number> {
  const bySite = await billCommissionBySiteId(range, sites)
  return bySite.get(siteId) ?? 0
}

function groupLines(
  items: Array<{ key: string; amount: number }>,
  nameByKey: Map<string, string>,
): DashboardReportLineDto[] {
  const totals = new Map<string, number>()
  for (const item of items) {
    if (!item.key) continue
    totals.set(item.key, round2((totals.get(item.key) ?? 0) + item.amount))
  }
  return [...totals.entries()]
    .map(([id, value]) => ({
      id,
      name: nameByKey.get(id) ?? 'Unassigned',
      value,
    }))
    .sort((a, b) => b.value - a.value)
}

async function computeOperatingProfit(range: DateRange): Promise<number> {
  const base = operatingLedgerWhere(range)
  const [cash, bank, commissionAgg] = await Promise.all([
    aggregatePeriodByEntryType('cash', base),
    aggregatePeriodByEntryType('bank', base as Prisma.BankEntryWhereInput),
    prisma.bill.aggregate({
      where: {
        deletedAt: null,
        date: dateRangeWhere(range),
        commissionAmount: { gt: 0 },
      },
      _sum: { commissionAmount: true },
    }),
  ])
  const commissionExpense = commissionAgg._sum.commissionAmount
    ? decimalToNumber(commissionAgg._sum.commissionAmount)
    : 0
  return round2(
    cash.incomeTotal + bank.incomeTotal - cash.expenseTotal - bank.expenseTotal - commissionExpense,
  )
}

export class DashboardReportsService {
  async getPnl(range: DateRange, siteId?: string): Promise<DashboardPnlDto> {
    if (siteId) return this.getPnlForSite(range, siteId)
    return this.getPnlBySite(range)
  }

  private async getPnlBySite(range: DateRange): Promise<DashboardPnlDto> {
    const where = operatingLedgerWhere(range)
    const [sites, groups, categories] = await Promise.all([
      prisma.site.findMany({
        where: { deletedAt: null, status: 'active' },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      prisma.cashEntry.groupBy({
        by: ['siteId', 'flowType', 'entryType', 'categoryId'],
        where: { ...where, flowType: { in: ['income', 'expense'] } },
        _sum: { amount: true },
      }),
      prisma.category.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true },
      }),
    ])

    const commissionBySite = await billCommissionBySiteId(range, sites)
    const categoryNames = new Map(categories.map((c) => [c.id, c.name]))
    const commissionCategoryIds = new Set(
      categories.filter((c) => isCommissionCategoryName(c.name)).map((c) => c.id),
    )

    const siteNames = new Map(sites.map((s) => [s.id, s.name]))
    siteNames.set(PNL_UNASSIGNED_SITE_ID, PNL_UNASSIGNED_SITE_NAME)

    const incomeTotals = new Map<string, number>()
    const expenseTotals = new Map<string, number>()
    for (const site of sites) {
      incomeTotals.set(site.id, 0)
      expenseTotals.set(site.id, 0)
    }

    let totalIncome = 0
    let totalExpense = 0

    const ensureSite = (siteKey: string) => {
      if (!incomeTotals.has(siteKey)) incomeTotals.set(siteKey, 0)
      if (!expenseTotals.has(siteKey)) expenseTotals.set(siteKey, 0)
    }

    for (const row of groups) {
      const amount = row._sum.amount ? decimalToNumber(row._sum.amount) : 0
      const siteKey = row.siteId ?? PNL_UNASSIGNED_SITE_ID
      ensureSite(siteKey)
      if (row.flowType === 'income' && row.entryType === 'credit') {
        // Commission is expense (Miscellaneous), not income — match site drill-down.
        const isCommission =
          (row.categoryId != null && commissionCategoryIds.has(row.categoryId)) ||
          isCommissionCategoryName(row.categoryId ? categoryNames.get(row.categoryId) : null)
        if (isCommission) {
          expenseTotals.set(siteKey, round2((expenseTotals.get(siteKey) ?? 0) + amount))
          totalExpense += amount
        } else {
          incomeTotals.set(siteKey, round2((incomeTotals.get(siteKey) ?? 0) + amount))
          totalIncome += amount
        }
      } else if (row.flowType === 'expense' && row.entryType === 'debit') {
        expenseTotals.set(siteKey, round2((expenseTotals.get(siteKey) ?? 0) + amount))
        totalExpense += amount
      }
    }

    for (const [siteKey, amount] of commissionBySite) {
      if (amount === 0) continue
      ensureSite(siteKey)
      expenseTotals.set(siteKey, round2((expenseTotals.get(siteKey) ?? 0) + amount))
      totalExpense += amount
    }

    const incomeBySite = [...incomeTotals.entries()]
      .map(([siteId, value]) => ({
        siteId,
        name: siteNames.get(siteId) ?? 'Unassigned',
        value: round2(value),
      }))
      .sort((a, b) => b.value - a.value)

    const expenseBySite = incomeBySite.map((row) => ({
      siteId: row.siteId,
      name: row.name,
      value: round2(expenseTotals.get(row.siteId!) ?? 0),
    }))

    return {
      incomeBySite,
      expenseBySite,
      totalIncome: round2(totalIncome),
      totalExpense: round2(totalExpense),
      profit: round2(totalIncome - totalExpense),
    }
  }

  private async getPnlForSite(range: DateRange, siteId: string): Promise<DashboardPnlDto> {
    const where: Prisma.CashEntryWhereInput = {
      ...operatingLedgerWhere(range),
      flowType: { in: ['income', 'expense'] },
      ...(siteId === PNL_UNASSIGNED_SITE_ID ? { siteId: null } : { siteId }),
    }

    const [groups, categories, sites] = await Promise.all([
      prisma.cashEntry.groupBy({
        by: ['categoryId', 'flowType', 'entryType'],
        where,
        _sum: { amount: true },
      }),
      prisma.category.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true },
      }),
      prisma.site.findMany({
        where: { deletedAt: null, status: 'active' },
        select: { id: true, name: true },
      }),
    ])

    const categoryNames = new Map(categories.map((c) => [c.id, c.name]))
    const incomeTotals = new Map<string, { name: string; value: number }>()
    const expenseTotals = new Map<string, { name: string; value: number }>()
    let totalIncome = 0
    let totalExpense = 0
    let miscellaneous = 0

    const bucket = (
      map: Map<string, { name: string; value: number }>,
      categoryId: string | null,
      amount: number,
      uncategorized: string,
    ) => {
      const key = categoryId ?? '__uncategorized__'
      const name = categoryId ? (categoryNames.get(categoryId) ?? uncategorized) : uncategorized
      const row = map.get(key) ?? { name, value: 0 }
      row.value = round2(row.value + amount)
      map.set(key, row)
    }

    for (const row of groups) {
      const amount = row._sum.amount ? decimalToNumber(row._sum.amount) : 0
      if (row.flowType === 'income' && row.entryType === 'credit') {
        const catName = row.categoryId ? categoryNames.get(row.categoryId) : null
        // Like the reference sheet, but Commission is not shown under Income —
        // it is rolled into Expense as Miscellaneous (with bill commission).
        if (isCommissionCategoryName(catName)) {
          miscellaneous = round2(miscellaneous + amount)
          totalExpense += amount
        } else {
          bucket(incomeTotals, row.categoryId, amount, 'Uncategorized Income')
          totalIncome += amount
        }
      } else if (row.flowType === 'expense' && row.entryType === 'debit') {
        bucket(expenseTotals, row.categoryId, amount, 'Uncategorized Expense')
        totalExpense += amount
      }
    }

    const billCommission = await billCommissionForSite(range, siteId, sites)
    miscellaneous = round2(miscellaneous + billCommission)
    totalExpense = round2(totalExpense + billCommission)

    if (miscellaneous > 0) {
      expenseTotals.set(PNL_MISCELLANEOUS_ID, {
        name: PNL_MISCELLANEOUS_NAME,
        value: miscellaneous,
      })
    }

    const toCategoryRows = (map: Map<string, { name: string; value: number }>) =>
      [...map.entries()]
        .map(([categoryId, row]) => ({
          categoryId: categoryId === '__uncategorized__' ? undefined : categoryId,
          name: row.name,
          value: row.value,
        }))
        .sort((a, b) => b.value - a.value)

    return {
      incomeBySite: toCategoryRows(incomeTotals),
      expenseBySite: toCategoryRows(expenseTotals),
      totalIncome: round2(totalIncome),
      totalExpense: round2(totalExpense),
      profit: round2(totalIncome - totalExpense),
    }
  }

  async getBalanceSheet(range: DateRange): Promise<DashboardBalanceSheetDto> {
    const activeLoanWhere = { deletedAt: null, status: 'active' as const }

    const [balances, profit, investors, investments, invTxs, loans, banks, agencies, vendors] =
      await Promise.all([
        openingBalanceService.getSummary(),
        computeOperatingProfit(range),
        prisma.investor.findMany({
          where: { deletedAt: null, status: 'active' },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        }),
        prisma.investment.findMany({
          where: { deletedAt: null },
          select: { id: true, investorId: true, investmentAmount: true },
        }),
        prisma.investmentTransaction.findMany({
          where: { deletedAt: null, date: dateRangeWhere(range) },
          select: { investmentId: true, amount: true },
        }),
        prisma.loan.findMany({
          where: activeLoanWhere,
          select: {
            loanType: true,
            partyType: true,
            lenderBankId: true,
            agencyId: true,
            vendorId: true,
            totalOutstanding: true,
          },
        }),
        prisma.bank.findMany({
          where: { deletedAt: null, status: 'active' },
          select: { id: true, name: true, ccLimit: true },
        }),
        prisma.agency.findMany({
          where: { deletedAt: null, status: 'active' },
          select: { id: true, name: true },
        }),
        prisma.vendor.findMany({
          where: { deletedAt: null, status: 'active' },
          select: { id: true, name: true },
        }),
      ])

    const investorNames = new Map(investors.map((i) => [i.id, i.name]))
    const bankNames = new Map(banks.map((b) => [b.id, b.name]))
    const agencyNames = new Map(agencies.map((a) => [a.id, a.name]))
    const vendorNames = new Map(vendors.map((v) => [v.id, v.name]))
    const investmentById = new Map(investments.map((i) => [i.id, i]))

    const capitalLines = groupLines(
      investments.map((i) => ({
        key: i.investorId,
        amount: decimalToNumber(i.investmentAmount),
      })),
      investorNames,
    )
    for (const inv of investors) {
      if (!capitalLines.some((line) => line.id === inv.id)) {
        capitalLines.push({ id: inv.id, name: inv.name, value: 0 })
      }
    }
    capitalLines.sort((a, b) => b.value - a.value)

    // Expose each active bank's configured CC limit in the balance-sheet response.
    const bankCcLines = banks
      .filter((b) => b.ccLimit != null && decimalToNumber(b.ccLimit) > 0)
      .map((b) => ({
        id: b.id,
        name: b.name,
        value: round2(decimalToNumber(b.ccLimit!)),
      }))
      .sort((a, b) => b.value - a.value)

    const lenderNames = new Map([...bankNames, ...agencyNames, ...vendorNames])
    const loansTakenLines = groupLines(
      loans
        .filter((l) => l.loanType === 'taken')
        .map((l) => ({
          key:
            l.partyType === 'bank'
              ? (l.lenderBankId ?? '')
              : l.partyType === 'individual'
                ? (l.vendorId ?? '')
                : (l.agencyId ?? ''),
          amount: decimalToNumber(l.totalOutstanding),
        })),
      lenderNames,
    )

    const fixedAssetLines = groupLines(
      invTxs
        .map((tx) => {
          const inv = investmentById.get(tx.investmentId)
          return inv
            ? { key: inv.investorId, amount: decimalToNumber(tx.amount) }
            : { key: '', amount: 0 }
        })
        .filter((x) => x.key),
      investorNames,
    )
    for (const inv of investors) {
      if (!fixedAssetLines.some((line) => line.id === inv.id)) {
        fixedAssetLines.push({ id: inv.id, name: inv.name, value: 0 })
      }
    }
    fixedAssetLines.sort((a, b) => b.value - a.value)

    const balanceLines: DashboardReportLineDto[] = [
      ...balances.banks.map((b) => ({
        id: b.bankId,
        name: b.bankName,
        value: b.currentBalance,
      })),
      { id: 'cash', name: 'Cash', value: balances.currentCashBalance },
    ]

    const partyNames = new Map([...agencyNames, ...vendorNames])
    const loansGivenLines = groupLines(
      loans
        .filter((l) => l.loanType === 'given' && (l.agencyId || l.vendorId))
        .map((l) => ({
          key: (l.partyType === 'individual' ? l.vendorId : l.agencyId) ?? '',
          amount: decimalToNumber(l.totalOutstanding),
        })),
      partyNames,
    )

    const capitalTotal = sectionTotal(capitalLines)
    const bankLoansTotal = sectionTotal(bankCcLines)
    const partyLoansTotal = sectionTotal(loansTakenLines)
    const fixedAssetsTotal = sectionTotal(fixedAssetLines)
    const balancesTotal = sectionTotal(balanceLines)
    const loansGivenTotal = sectionTotal(loansGivenLines)

    const totalLiabilities = round2(capitalTotal + bankLoansTotal + partyLoansTotal + profit)
    const totalAssets = round2(fixedAssetsTotal + balancesTotal + loansGivenTotal)
    const difference = round2(totalAssets - totalLiabilities)

    return {
      capital: { title: 'Capital Account', lines: capitalLines, total: capitalTotal },
      bankLoans: { title: 'Bank CC', lines: bankCcLines, total: bankLoansTotal },
      partyLoans: { title: 'Loan Taken A/c', lines: loansTakenLines, total: partyLoansTotal },
      profit,
      totalLiabilities,
      fixedAssets: { title: 'Fixed Assets', lines: fixedAssetLines, total: fixedAssetsTotal },
      balances: { title: 'Balance', lines: balanceLines, total: balancesTotal },
      loansGiven: { title: 'Loan / Advance', lines: loansGivenLines, total: loansGivenTotal },
      totalAssets,
      balanced: Math.abs(difference) < 0.01,
      difference,
    }
  }
}

export const dashboardReportsService = new DashboardReportsService()
