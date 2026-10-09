import type { Prisma } from '@prisma/client'
import { prisma } from '../../database/prisma.client.js'
import { decimalToNumber, parseDateOnly, round2 } from '../../shared/finance/money.js'
import { openingBalanceService } from '../openingBalance.service.js'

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
  secondaryAssets: DashboardReportSectionDto
  totalAssets: number
  balanced: boolean
  difference: number
}

export const PNL_UNASSIGNED_SITE_ID = '__pnl_unassigned_site__'
export const PNL_UNASSIGNED_SITE_NAME = 'Unassigned'
/** Synthetic expense line: bill commission + ledger commission category. */
export const PNL_MISCELLANEOUS_ID = '__pnl_miscellaneous__'
export const PNL_MISCELLANEOUS_NAME = 'Miscellaneous Expense'

/** @deprecated Prefer PNL_MISCELLANEOUS_* — bill commission uses the same label. */
export const PNL_COMMISSION_ID = PNL_MISCELLANEOUS_ID
export const PNL_COMMISSION_NAME = PNL_MISCELLANEOUS_NAME
/** Balance Sheet section: investment payouts in the selected date range (not a FA register). */
export const BS_INVESTMENT_PAYOUTS_TITLE = 'Investment Payouts'
export const BS_SECONDARY_ASSET_TITLE = 'Secondary Asset'
export const BS_UNASSIGNED_PARTY_ID = '__bs_unassigned_party__'

type SecondaryAssetBill = {
  agencyId: string | null
  agency: { name: string } | null
  netAmount: { toNumber(): number }
  commissionAmount: { toNumber(): number }
}

/**
 * Secondary Asset per party = Σ(bill Net Amount − Commission).
 * Commission itself is P&L (Miscellaneous Expense), so the two never overlap.
 */
export function secondaryAssetLines(bills: SecondaryAssetBill[]): DashboardReportLineDto[] {
  const totals = new Map<string, { name: string; value: number }>()
  for (const bill of bills) {
    const key = bill.agencyId ?? BS_UNASSIGNED_PARTY_ID
    const row = totals.get(key) ?? { name: bill.agency?.name ?? 'Unassigned', value: 0 }
    row.value = round2(row.value + decimalToNumber(bill.netAmount) - decimalToNumber(bill.commissionAmount))
    totals.set(key, row)
  }
  return [...totals.entries()]
    .map(([id, row]) => ({ id, name: row.name, value: row.value }))
    .sort((a, b) => b.value - a.value)
}

export const BS_HTC_LINE_ID = 'htc'
export const BS_HTC_LINE_NAME = 'HTC'

type HtcFlowGroup = {
  flowType: 'income' | 'expense' | null
  _sum: { amount: { toNumber(): number } | null }
  _count: { _all: number }
}

/** Loan / Advance line for Type = HTC bank entries: Σ Expense − Σ Income. Null when there are none. */
export function htcLoanAdvanceLine(groups: HtcFlowGroup[]): DashboardReportLineDto | null {
  if (!groups.some((g) => g._count._all > 0)) return null
  let value = 0
  for (const g of groups) {
    const amount = g._sum.amount ? decimalToNumber(g._sum.amount) : 0
    if (g.flowType === 'expense') value += amount
    else if (g.flowType === 'income') value -= amount
  }
  return { id: BS_HTC_LINE_ID, name: BS_HTC_LINE_NAME, value: round2(value) }
}

/** Ledger categories that are deposits / loans: Balance Sheet (Loan / Advance) only, never P&L. */
export const BS_LOAN_ADVANCE_CATEGORY_NAMES = ['fdr', 'unsecured loans'] as const

export function isLoanAdvanceCategoryName(name: string | null | undefined): boolean {
  const key = (name ?? '').trim().toLowerCase()
  return (BS_LOAN_ADVANCE_CATEGORY_NAMES as readonly string[]).includes(key)
}

type LoanAdvanceCategoryGroup = {
  categoryId: string | null
  flowType: 'income' | 'expense' | null
  entryType: 'credit' | 'debit'
  _sum: { amount: { toNumber(): number } | null }
}

/** One Loan / Advance line per category: Σ Expense − Σ Income (same rule as HTC). */
export function loanAdvanceCategoryLines(
  groups: LoanAdvanceCategoryGroup[],
  categoryNames: Map<string, string>,
): DashboardReportLineDto[] {
  const totals = new Map<string, number>()
  for (const g of groups) {
    if (!g.categoryId) continue
    const amount = g._sum.amount ? decimalToNumber(g._sum.amount) : 0
    let delta = 0
    if (g.flowType === 'expense' && g.entryType === 'debit') delta = amount
    else if (g.flowType === 'income' && g.entryType === 'credit') delta = -amount
    else continue
    totals.set(g.categoryId, round2((totals.get(g.categoryId) ?? 0) + delta))
  }
  return [...totals.entries()].map(([categoryId, value]) => ({
    id: categoryId,
    categoryId,
    name: categoryNames.get(categoryId) ?? 'Loan / Advance',
    value,
  }))
}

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

function operatingLedgerWhere(date: Prisma.DateTimeFilter) {
  return {
    deletedAt: null,
    entryClass: 'operating' as const,
    source: { notIn: ['loan' as const, 'investment' as const] },
    date,
  }
}

/**
 * Operating P&L ledger rows: all income; expenses only when not tied to a Secondary site.
 * Secondary ledger expense is replaced by Bill Register commission (Miscellaneous Expense).
 */
function operatingPnlWhereExcludingSecondaryExpense(date: Prisma.DateTimeFilter) {
  return {
    ...operatingLedgerWhere(date),
    OR: [
      { flowType: 'income' as const },
      { flowType: 'expense' as const, refSiteId: null },
    ],
  }
}

/**
 * Bank variant: a Type = Second/Secondary entry mapped to a main site has no refSiteId,
 * but its live Secondary bill still moves it to Secondary Asset + commission.
 * Type = HTC entries are Balance Sheet (Loan / Advance) only.
 */
function bankPnlWhereExcludingSecondaryExpense(date: Prisma.DateTimeFilter): Prisma.BankEntryWhereInput {
  return {
    ...operatingLedgerWhere(date),
    isHtc: false,
    OR: [
      { flowType: 'income' },
      {
        flowType: 'expense',
        refSiteId: null,
        NOT: { secondaryBill: { is: { deletedAt: null } } },
      },
    ],
  }
}

type PnlLedgerGroup = {
  siteId?: string | null
  flowType: 'income' | 'expense' | null
  entryType: 'credit' | 'debit'
  categoryId: string | null
  _sum: { amount: { toNumber(): number } | null }
}

function sectionTotal(lines: DashboardReportLineDto[]): number {
  return round2(lines.reduce((sum, line) => sum + line.value, 0))
}

function normSiteName(name: string): string {
  return name.trim().toLowerCase()
}

/** Unique name → id; duplicate names that point at different ids are dropped. */
export function uniqueNormNameToId(rows: Array<{ name: string; id: string }>): Map<string, string> {
  const seen = new Map<string, { id: string; unique: boolean }>()
  for (const row of rows) {
    const key = normSiteName(row.name)
    if (!key) continue
    const prev = seen.get(key)
    if (!prev) seen.set(key, { id: row.id, unique: true })
    else if (prev.id !== row.id) prev.unique = false
  }
  const out = new Map<string, string>()
  for (const [key, value] of seen) {
    if (value.unique) out.set(key, value.id)
  }
  return out
}

/**
 * Attribute a bill's site name to a main site for P&L.
 * Secondary site names (and their aliases) roll up to the parent main site
 * so commission is expense on the main site, not Unassigned.
 */
export function resolvePnlCommissionSiteId(
  siteName: string | null | undefined,
  siteIdByNormName: Map<string, string>,
  mainSiteIdBySecondaryName: Map<string, string>,
): string {
  const raw = (siteName ?? '').trim()
  if (!raw) return PNL_UNASSIGNED_SITE_ID
  const key = raw.toLowerCase()
  return siteIdByNormName.get(key)
    ?? mainSiteIdBySecondaryName.get(key)
    ?? PNL_UNASSIGNED_SITE_ID
}

/**
 * Sum bill commission in range.
 * Site name matches a main site, else a secondary site → parent main site.
 * Unmatched / blank names go to Unassigned.
 */
async function billCommissionBySiteId(
  range: DateRange,
  sites: SiteRef[],
): Promise<Map<string, number>> {
  const [bills, secondarySites, secondaryAliases, siteAliases] = await Promise.all([
    prisma.bill.findMany({
      where: {
        deletedAt: null,
        date: dateRangeWhere(range),
        commissionAmount: { gt: 0 },
      },
      select: { siteName: true, commissionAmount: true },
    }),
    prisma.secondarySite.findMany({
      where: { deletedAt: null },
      select: { name: true, siteId: true },
    }),
    prisma.secondarySiteAlias.findMany({
      select: { alias: true, secondarySite: { select: { siteId: true } } },
    }),
    prisma.siteAlias.findMany({
      select: { alias: true, siteId: true },
    }),
  ])

  const siteIdByName = new Map(sites.map((s) => [normSiteName(s.name), s.id]))
  for (const alias of siteAliases) {
    const key = normSiteName(alias.alias)
    if (key && !siteIdByName.has(key)) siteIdByName.set(key, alias.siteId)
  }

  const mainSiteIdBySecondaryName = uniqueNormNameToId([
    ...secondarySites.map((s) => ({ name: s.name, id: s.siteId })),
    ...secondaryAliases.map((a) => ({ name: a.alias, id: a.secondarySite.siteId })),
  ])

  const totals = new Map<string, number>()

  for (const bill of bills) {
    const siteKey = resolvePnlCommissionSiteId(
      bill.siteName,
      siteIdByName,
      mainSiteIdBySecondaryName,
    )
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

function isCommissionCategory(
  categoryId: string | null,
  commissionCategoryIds: Set<string>,
  categoryNames: Map<string, string>,
): boolean {
  if (categoryId != null && commissionCategoryIds.has(categoryId)) return true
  return isCommissionCategoryName(categoryId ? categoryNames.get(categoryId) : null)
}

export class DashboardReportsService {
  async getPnl(range: DateRange, siteId?: string): Promise<DashboardPnlDto> {
    if (siteId) return this.getPnlForSite(range, siteId)
    return this.getPnlBySite(range)
  }

  private async getPnlBySite(range: DateRange): Promise<DashboardPnlDto> {
    const where = operatingPnlWhereExcludingSecondaryExpense(dateRangeWhere(range))
    const [sites, cashGroups, bankGroups, categories] = await Promise.all([
      prisma.site.findMany({
        where: { deletedAt: null, status: 'active' },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      prisma.cashEntry.groupBy({
        by: ['siteId', 'flowType', 'entryType', 'categoryId'],
        where,
        _sum: { amount: true },
      }),
      prisma.bankEntry.groupBy({
        by: ['siteId', 'flowType', 'entryType', 'categoryId'],
        where: bankPnlWhereExcludingSecondaryExpense(dateRangeWhere(range)),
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

    const applyRow = (row: PnlLedgerGroup, siteKey: string) => {
      if (isLoanAdvanceCategoryName(row.categoryId ? categoryNames.get(row.categoryId) : null)) return
      const amount = row._sum.amount ? decimalToNumber(row._sum.amount) : 0
      ensureSite(siteKey)
      if (row.flowType === 'income' && row.entryType === 'credit') {
        // Commission is expense (Miscellaneous), not income — match site drill-down.
        if (isCommissionCategory(row.categoryId, commissionCategoryIds, categoryNames)) {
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

    for (const row of cashGroups) {
      applyRow(row, row.siteId ?? PNL_UNASSIGNED_SITE_ID)
    }
    // Bank/cash expenses with Secondary site excluded by where; income still rolls by siteId.
    for (const row of bankGroups) {
      applyRow(row, row.siteId ?? PNL_UNASSIGNED_SITE_ID)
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
    const siteFilter =
      siteId === PNL_UNASSIGNED_SITE_ID ? { siteId: null } : { siteId }
    const ledgerWhere = {
      ...operatingPnlWhereExcludingSecondaryExpense(dateRangeWhere(range)),
      ...siteFilter,
    }

    const [groups, bankGroups, categories, sites] = await Promise.all([
      prisma.cashEntry.groupBy({
        by: ['categoryId', 'flowType', 'entryType'],
        where: ledgerWhere,
        _sum: { amount: true },
      }),
      prisma.bankEntry.groupBy({
        by: ['categoryId', 'flowType', 'entryType'],
        where: { ...bankPnlWhereExcludingSecondaryExpense(dateRangeWhere(range)), ...siteFilter },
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
    let miscellaneousExpense = 0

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

    for (const row of [...groups, ...bankGroups]) {
      const amount = row._sum.amount ? decimalToNumber(row._sum.amount) : 0
      const catName = row.categoryId ? categoryNames.get(row.categoryId) : null
      if (isLoanAdvanceCategoryName(catName)) continue
      if (row.flowType === 'income' && row.entryType === 'credit') {
        // Ledger "Commission" category → Miscellaneous Expense (not Income).
        if (isCommissionCategoryName(catName)) {
          miscellaneousExpense = round2(miscellaneousExpense + amount)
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
    miscellaneousExpense = round2(miscellaneousExpense + billCommission)
    totalExpense = round2(totalExpense + billCommission)

    // Bill commission (Secondary) + ledger commission category → Miscellaneous Expense
    if (miscellaneousExpense > 0) {
      expenseTotals.set(PNL_MISCELLANEOUS_ID, {
        name: PNL_MISCELLANEOUS_NAME,
        value: miscellaneousExpense,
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

    const [balances, pnl, investors, investments, invTxs, loans, banks, agencies, vendors, secondaryBills, htcGroups] =
      await Promise.all([
        openingBalanceService.getSummaryAsOf(range.toDate),
        this.getPnlBySite(range),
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
        // Linked entries are kept out of P&L by this live bill (see bankPnlWhereExcludingSecondaryExpense).
        prisma.bill.findMany({
          where: {
            deletedAt: null,
            isSecondary: true,
            date: dateRangeWhere(range),
            OR: [
              { secondaryBankEntryId: null },
              { secondaryBankEntry: { deletedAt: null } },
            ],
          },
          select: {
            agencyId: true,
            agency: { select: { name: true } },
            netAmount: true,
            commissionAmount: true,
          },
        }),
        // Running balance up to the report date, like loan outstanding.
        prisma.bankEntry.groupBy({
          by: ['flowType'],
          where: { deletedAt: null, isHtc: true, date: { lte: parseDateOnly(range.toDate) } },
          _sum: { amount: true },
          _count: { _all: true },
        }),
      ])

    const loanAdvanceCategories = (await prisma.category.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
    })).filter((c) => isLoanAdvanceCategoryName(c.name))
    const loanAdvanceCategoryIds = loanAdvanceCategories.map((c) => c.id)
    // Running balance up to the report date, like HTC.
    const loanAdvanceDate: Prisma.DateTimeFilter = { lte: parseDateOnly(range.toDate) }
    const [cashLoanAdvanceGroups, bankLoanAdvanceGroups] = await Promise.all([
      prisma.cashEntry.groupBy({
        by: ['categoryId', 'flowType', 'entryType'],
        where: {
          ...operatingPnlWhereExcludingSecondaryExpense(loanAdvanceDate),
          categoryId: { in: loanAdvanceCategoryIds },
        },
        _sum: { amount: true },
      }),
      prisma.bankEntry.groupBy({
        by: ['categoryId', 'flowType', 'entryType'],
        where: {
          ...bankPnlWhereExcludingSecondaryExpense(loanAdvanceDate),
          categoryId: { in: loanAdvanceCategoryIds },
        },
        _sum: { amount: true },
      }),
    ])

    const profit = pnl.profit // same P&L figure shown on Profit & Loss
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
    const htcLine = htcLoanAdvanceLine(htcGroups)
    if (htcLine) loansGivenLines.push(htcLine)
    loansGivenLines.push(
      ...loanAdvanceCategoryLines(
        [...cashLoanAdvanceGroups, ...bankLoanAdvanceGroups],
        new Map(loanAdvanceCategories.map((c) => [c.id, c.name])),
      ),
    )

    const capitalTotal = sectionTotal(capitalLines)
    const bankLoansTotal = sectionTotal(bankCcLines)
    const partyLoansTotal = sectionTotal(loansTakenLines)
    const fixedAssetsTotal = sectionTotal(fixedAssetLines)
    const balancesTotal = sectionTotal(balanceLines)
    const loansGivenTotal = sectionTotal(loansGivenLines)
    const secondaryAssetLinesList = secondaryAssetLines(secondaryBills)
    const secondaryAssetsTotal = sectionTotal(secondaryAssetLinesList)

    const totalLiabilities = round2(capitalTotal + bankLoansTotal + partyLoansTotal + profit)
    const totalAssets = round2(fixedAssetsTotal + balancesTotal + loansGivenTotal + secondaryAssetsTotal)
    const difference = round2(totalAssets - totalLiabilities)

    return {
      capital: { title: 'Capital Account', lines: capitalLines, total: capitalTotal },
      bankLoans: { title: 'Bank CC', lines: bankCcLines, total: bankLoansTotal },
      partyLoans: { title: 'Loan Taken A/c', lines: loansTakenLines, total: partyLoansTotal },
      profit,
      totalLiabilities,
      fixedAssets: { title: BS_INVESTMENT_PAYOUTS_TITLE, lines: fixedAssetLines, total: fixedAssetsTotal },
      balances: { title: 'Balance', lines: balanceLines, total: balancesTotal },
      loansGiven: { title: 'Loan / Advance', lines: loansGivenLines, total: loansGivenTotal },
      secondaryAssets: {
        title: BS_SECONDARY_ASSET_TITLE,
        lines: secondaryAssetLinesList,
        total: secondaryAssetsTotal,
      },
      totalAssets,
      balanced: Math.abs(difference) < 0.01,
      difference,
    }
  }
}

export const dashboardReportsService = new DashboardReportsService()
