import type { Prisma } from '@prisma/client'
import { billRepository } from '../repositories/bill.repository.js'
import { prisma } from '../database/prisma.client.js'
import { mapBill } from '../shared/finance/billDto.js'
import { decimalToNumber, formatDateOnly, parseDateOnly, round2 } from '../shared/finance/money.js'
import { paginatedResult } from '../shared/utils/index.js'
import type {
  BillReportFilter,
  BillReportListQuery,
} from '../validators/billReport.validator.js'

function buildReportWhere(filter: BillReportFilter): Prisma.BillWhereInput {
  return {
    direction: filter.direction ?? 'inward',
    ...(filter.agencyId ? { agencyId: filter.agencyId } : {}),
    ...(filter.districtId ? { districtId: filter.districtId } : {}),
    ...(filter.siteName
      ? { siteName: { equals: filter.siteName, mode: 'insensitive' as const } }
      : {}),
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

export class BillReportService {
  async summary(filter: BillReportFilter) {
    const where = buildReportWhere(filter)
    const agg = await billRepository.aggregateSums(where)
    const count = agg._count._all
    const totalNet = sumNum(agg._sum.netAmount)
    const totalCommission = sumNum(agg._sum.commissionAmount)
    const totalInitialDue = sumNum(agg._sum.initialDueAmount)
    const totalRemaining = sumNum(agg._sum.remainingAmount)
    const totalTds = sumNum(agg._sum.tdsAmount)
    const totalSettled = round2(totalInitialDue - totalRemaining)
    // Inward KPI pending: net − commission − settled + TDS (matches frontend list KPI)
    const pending =
      filter.direction === 'outward'
        ? totalRemaining
        : round2(totalNet - totalCommission - totalSettled + totalTds)

    return {
      direction: filter.direction ?? 'inward',
      count,
      totalBillAmount: filter.direction === 'outward' ? sumNum(agg._sum.totalAmount) : totalNet,
      totalCommissionPaid: totalCommission,
      netReceivable: round2(totalNet - totalCommission),
      totalSettled,
      pending,
      outstandingAmount: totalRemaining,
    }
  }

  async pending(query: BillReportListQuery) {
    return this.listWithStatus({ ...query, statusFilter: ['open', 'partial'] })
  }

  async paid(query: BillReportListQuery) {
    return this.listWithStatus({ ...query, statusFilter: ['closed'] })
  }

  async byAgency(filter: BillReportFilter) {
    const where = buildReportWhere(filter)
    const [groups, siteGroups] = await Promise.all([
      billRepository.groupByAgency(where),
      billRepository.groupSiteNamesByAgency(where),
    ])
    const agencyIds = groups.map((g) => g.agencyId).filter((id): id is string => !!id)
    const agencies =
      agencyIds.length === 0
        ? []
        : await prisma.agency.findMany({
            where: { id: { in: agencyIds }, deletedAt: null },
            select: { id: true, name: true },
          })
    const nameById = new Map(agencies.map((a) => [a.id, a.name] as const))
    const siteNamesByAgency = new Map<string | null, string[]>()
    for (const row of siteGroups) {
      const name = row.siteName?.trim()
      if (!name) continue
      const key = row.agencyId
      const names = siteNamesByAgency.get(key) ?? []
      if (!names.some((n) => n.toLowerCase() === name.toLowerCase())) {
        names.push(name)
      }
      siteNamesByAgency.set(key, names)
    }

    const items = groups.map((g) => {
      const initialDue = sumNum(g._sum.initialDueAmount)
      const remaining = sumNum(g._sum.remainingAmount)
      const siteNames = siteNamesByAgency.get(g.agencyId) ?? []
      return {
        agencyId: g.agencyId,
        agencyName: g.agencyId ? nameById.get(g.agencyId) ?? null : null,
        siteNames,
        siteName: siteNames.length === 1 ? siteNames[0] : siteNames.length > 1 ? siteNames.join(', ') : null,
        count: g._count._all,
        netAmount: sumNum(g._sum.netAmount),
        totalAmount: sumNum(g._sum.totalAmount),
        commissionAmount: sumNum(g._sum.commissionAmount),
        initialDueAmount: initialDue,
        remainingAmount: remaining,
        settledAmount: round2(initialDue - remaining),
      }
    })

    return { items, grandTotal: this.rollup(items) }
  }

  async byDate(filter: BillReportFilter) {
    const where = buildReportWhere(filter)
    const groups = await billRepository.groupByDate(where)
    const items = groups.map((g) => {
      const initialDue = sumNum(g._sum.initialDueAmount)
      const remaining = sumNum(g._sum.remainingAmount)
      return {
        date: formatDateOnly(g.date),
        count: g._count._all,
        netAmount: sumNum(g._sum.netAmount),
        totalAmount: sumNum(g._sum.totalAmount),
        commissionAmount: sumNum(g._sum.commissionAmount),
        initialDueAmount: initialDue,
        remainingAmount: remaining,
        settledAmount: round2(initialDue - remaining),
      }
    })
    return { items, grandTotal: this.rollup(items) }
  }

  async byStatus(filter: BillReportFilter) {
    const where = buildReportWhere(filter)
    const groups = await billRepository.groupByStatus(where)
    const items = groups.map((g) => {
      const initialDue = sumNum(g._sum.initialDueAmount)
      const remaining = sumNum(g._sum.remainingAmount)
      return {
        status: g.status,
        count: g._count._all,
        netAmount: sumNum(g._sum.netAmount),
        totalAmount: sumNum(g._sum.totalAmount),
        commissionAmount: sumNum(g._sum.commissionAmount),
        initialDueAmount: initialDue,
        remainingAmount: remaining,
        settledAmount: round2(initialDue - remaining),
      }
    })
    return { items, grandTotal: this.rollup(items) }
  }

  private async listWithStatus(
    query: BillReportListQuery & { statusFilter: Array<'open' | 'partial' | 'closed'> },
  ) {
    const where: Prisma.BillWhereInput = {
      ...buildReportWhere(query),
      status: { in: query.statusFilter },
    }
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await billRepository.list(where, skip, query.limit, orderBy)
    return paginatedResult(
      rows.map((r) => mapBill(r, { includeSettlements: false })),
      query.page,
      query.limit,
      total,
    )
  }

  private rollup(
    items: Array<{
      count: number
      netAmount: number
      totalAmount: number
      commissionAmount: number
      initialDueAmount: number
      remainingAmount: number
      settledAmount: number
    }>,
  ) {
    return items.reduce(
      (acc, row) => ({
        count: acc.count + row.count,
        netAmount: round2(acc.netAmount + row.netAmount),
        totalAmount: round2(acc.totalAmount + row.totalAmount),
        commissionAmount: round2(acc.commissionAmount + row.commissionAmount),
        initialDueAmount: round2(acc.initialDueAmount + row.initialDueAmount),
        remainingAmount: round2(acc.remainingAmount + row.remainingAmount),
        settledAmount: round2(acc.settledAmount + row.settledAmount),
      }),
      {
        count: 0,
        netAmount: 0,
        totalAmount: 0,
        commissionAmount: 0,
        initialDueAmount: 0,
        remainingAmount: 0,
        settledAmount: 0,
      },
    )
  }
}

export const billReportService = new BillReportService()
