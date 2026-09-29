import type { Prisma } from '@prisma/client'
import { investmentRepository } from '../repositories/investment.repository.js'
import { investmentTransactionRepository } from '../repositories/investmentTransaction.repository.js'
import { investorRepository } from '../repositories/investor.repository.js'
import { mapInvestment, mapInvestmentTransaction } from '../shared/finance/investmentDto.js'
import { decimalToNumber, formatDateOnly, parseDateOnly, round2 } from '../shared/finance/money.js'
import { paginatedResult } from '../shared/utils/index.js'
import type {
  InvestmentReportFilter,
  InvestmentReportListQuery,
  InvestmentTransactionReportQuery,
} from '../validators/investmentReport.validator.js'

function buildInvestmentWhere(filter: InvestmentReportFilter): Prisma.InvestmentWhereInput {
  return {
    ...(filter.investorId ? { investorId: filter.investorId } : {}),
    ...(filter.status ? { status: filter.status } : {}),
    ...(filter.fromDate || filter.toDate
      ? {
          date: {
            ...(filter.fromDate ? { gte: parseDateOnly(filter.fromDate) } : {}),
            ...(filter.toDate ? { lte: parseDateOnly(filter.toDate) } : {}),
          },
        }
      : {}),
  }
}

function buildTxWhere(filter: InvestmentReportFilter): Prisma.InvestmentTransactionWhereInput {
  const investmentFilter: Prisma.InvestmentWhereInput = {
    deletedAt: null,
    ...(filter.investorId ? { investorId: filter.investorId } : {}),
    ...(filter.status ? { status: filter.status } : {}),
  }
  return {
    ...((filter.investorId || filter.status) ? { investment: investmentFilter } : {}),
    ...(filter.fromDate || filter.toDate
      ? {
          date: {
            ...(filter.fromDate ? { gte: parseDateOnly(filter.fromDate) } : {}),
            ...(filter.toDate ? { lte: parseDateOnly(filter.toDate) } : {}),
          },
        }
      : {}),
  }
}

function sumNum(value: { toNumber(): number } | null | undefined): number {
  return value ? decimalToNumber(value) : 0
}

export class InvestmentReportService {
  async summary(filter: InvestmentReportFilter) {
    const where = buildInvestmentWhere(filter)
    const agg = await investmentRepository.aggregateSums(where)
    const byStatus = await investmentRepository.groupByStatus(where)

    return {
      count: agg._count._all,
      totalInvestmentAmount: sumNum(agg._sum.investmentAmount),
      totalGivenAmount: sumNum(agg._sum.givenAmount),
      totalPendingAmount: sumNum(agg._sum.pendingAmount),
      totalProfitAmount: sumNum(agg._sum.profitAmount),
      byStatus: byStatus.map((g) => ({
        status: g.status,
        count: g._count._all,
        investmentAmount: sumNum(g._sum.investmentAmount),
        givenAmount: sumNum(g._sum.givenAmount),
        pendingAmount: sumNum(g._sum.pendingAmount),
        profitAmount: sumNum(g._sum.profitAmount),
      })),
    }
  }

  async byInvestors(filter: InvestmentReportFilter) {
    const where = buildInvestmentWhere(filter)
    const groups = await investmentRepository.groupByInvestor(where)
    const items = await Promise.all(
      groups.map(async (g) => {
        const investor = await investorRepository.findById(g.investorId)
        return {
          investorId: g.investorId,
          investorName: investor?.name ?? null,
          investorPhone: investor?.phone ?? null,
          count: g._count._all,
          investmentAmount: sumNum(g._sum.investmentAmount),
          givenAmount: sumNum(g._sum.givenAmount),
          pendingAmount: sumNum(g._sum.pendingAmount),
          profitAmount: sumNum(g._sum.profitAmount),
        }
      }),
    )
    return {
      items,
      grandTotal: this.rollup(items),
    }
  }

  async profit(filter: InvestmentReportFilter) {
    const where: Prisma.InvestmentWhereInput = {
      ...buildInvestmentWhere(filter),
      profitAmount: { gt: 0 },
    }
    const agg = await investmentRepository.aggregateSums(where)
    const groups = await investmentRepository.groupByInvestor(where)
    const items = await Promise.all(
      groups.map(async (g) => {
        const investor = await investorRepository.findById(g.investorId)
        return {
          investorId: g.investorId,
          investorName: investor?.name ?? null,
          count: g._count._all,
          investmentAmount: sumNum(g._sum.investmentAmount),
          profitAmount: sumNum(g._sum.profitAmount),
        }
      }),
    )
    return {
      count: agg._count._all,
      totalInvestmentAmount: sumNum(agg._sum.investmentAmount),
      totalProfitAmount: sumNum(agg._sum.profitAmount),
      items,
    }
  }

  async pending(query: InvestmentReportListQuery) {
    const where: Prisma.InvestmentWhereInput = {
      ...buildInvestmentWhere(query),
      pendingAmount: { gt: 0 },
    }
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await investmentRepository.list(where, skip, query.limit, orderBy)
    return paginatedResult(
      rows.map((r) => mapInvestment(r, { includeTransactions: false })),
      query.page,
      query.limit,
      total,
    )
  }

  async transactions(query: InvestmentTransactionReportQuery) {
    const where = buildTxWhere(query)
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await investmentTransactionRepository.list(
      where,
      skip,
      query.limit,
      orderBy,
    )
    return paginatedResult(
      rows.map((r) => ({
        ...mapInvestmentTransaction(r),
        investorId: r.investment?.investorId,
        investorName: r.investment?.investor?.name,
      })),
      query.page,
      query.limit,
      total,
    )
  }

  async byDate(filter: InvestmentReportFilter) {
    const where = buildInvestmentWhere(filter)
    const groups = await investmentRepository.groupByDate(where)
    const txWhere = buildTxWhere(filter)
    const txGroups = await investmentTransactionRepository.groupByDate(txWhere)
    const txByDate = new Map(
      txGroups.map((g) => [
        formatDateOnly(g.date),
        { count: g._count._all, amount: sumNum(g._sum.amount) },
      ]),
    )

    const items = groups.map((g) => {
      const date = formatDateOnly(g.date)
      const tx = txByDate.get(date)
      return {
        date,
        investmentCount: g._count._all,
        investmentAmount: sumNum(g._sum.investmentAmount),
        givenAmount: sumNum(g._sum.givenAmount),
        pendingAmount: sumNum(g._sum.pendingAmount),
        profitAmount: sumNum(g._sum.profitAmount),
        transactionCount: tx?.count ?? 0,
        transactionAmount: tx?.amount ?? 0,
      }
    })

    return {
      items,
      grandTotal: items.reduce(
        (acc, row) => ({
          investmentCount: acc.investmentCount + row.investmentCount,
          investmentAmount: round2(acc.investmentAmount + row.investmentAmount),
          givenAmount: round2(acc.givenAmount + row.givenAmount),
          pendingAmount: round2(acc.pendingAmount + row.pendingAmount),
          profitAmount: round2(acc.profitAmount + row.profitAmount),
          transactionCount: acc.transactionCount + row.transactionCount,
          transactionAmount: round2(acc.transactionAmount + row.transactionAmount),
        }),
        {
          investmentCount: 0,
          investmentAmount: 0,
          givenAmount: 0,
          pendingAmount: 0,
          profitAmount: 0,
          transactionCount: 0,
          transactionAmount: 0,
        },
      ),
    }
  }

  private rollup(
    items: Array<{
      count: number
      investmentAmount: number
      givenAmount: number
      pendingAmount: number
      profitAmount: number
    }>,
  ) {
    return items.reduce(
      (acc, row) => ({
        count: acc.count + row.count,
        investmentAmount: round2(acc.investmentAmount + row.investmentAmount),
        givenAmount: round2(acc.givenAmount + row.givenAmount),
        pendingAmount: round2(acc.pendingAmount + row.pendingAmount),
        profitAmount: round2(acc.profitAmount + row.profitAmount),
      }),
      {
        count: 0,
        investmentAmount: 0,
        givenAmount: 0,
        pendingAmount: 0,
        profitAmount: 0,
      },
    )
  }
}

export const investmentReportService = new InvestmentReportService()
