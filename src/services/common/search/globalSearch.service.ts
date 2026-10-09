import type { Request } from 'express'
import { PERMISSIONS } from '../../../constants/permissions.js'
import { AuditAction } from '../../../enums/auditAction.enum.js'
import { prisma } from '../../../database/prisma.client.js'
import { logCommonAudit } from '../../../shared/audit/auditCommon.js'
import { ValidationAppError } from '../../../shared/exceptions/AppError.js'
import { formatDateOnly } from '../../../shared/finance/money.js'
import { logActivity } from '../activity/activityLog.service.js'

export type SearchHit = {
  type: string
  id: string
  title: string
  subtitle?: string
  status?: string
}

export type SearchTypeHandler = {
  type: string
  requiredPermission: string
  search: (q: string, limit: number) => Promise<SearchHit[]>
}

const registry: SearchTypeHandler[] = []

export function registerSearchType(handler: SearchTypeHandler): void {
  if (!registry.find((h) => h.type === handler.type)) {
    registry.push(handler)
  }
}

function ensureDefaultSearchTypes(): void {
  if (registry.length) return

  registerSearchType({
    type: 'users',
    requiredPermission: PERMISSIONS.AUTH_MANAGE,
    search: async (q, limit) => {
      const rows = await prisma.user.findMany({
        where: {
          deletedAt: null,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: limit,
        orderBy: { name: 'asc' },
        select: { id: true, name: true, email: true, isActive: true },
      })
      return rows.map((r) => ({
        type: 'users',
        id: r.id,
        title: r.name,
        subtitle: r.email,
        status: r.isActive ? 'active' : 'inactive',
      }))
    },
  })

  registerSearchType({
    type: 'agencies',
    requiredPermission: PERMISSIONS.MASTERS_READ,
    search: async (q, limit) => {
      const rows = await prisma.agency.findMany({
        where: {
          deletedAt: null,
          name: { contains: q, mode: 'insensitive' },
        },
        take: limit,
        orderBy: { name: 'asc' },
        select: { id: true, name: true, status: true },
      })
      return rows.map((r) => ({
        type: 'agencies',
        id: r.id,
        title: r.name,
        status: r.status,
      }))
    },
  })

  registerSearchType({
    type: 'districts',
    requiredPermission: PERMISSIONS.MASTERS_READ,
    search: async (q, limit) => {
      const rows = await prisma.district.findMany({
        where: {
          deletedAt: null,
          name: { contains: q, mode: 'insensitive' },
        },
        take: limit,
        orderBy: { name: 'asc' },
        select: { id: true, name: true, status: true },
      })
      return rows.map((r) => ({
        type: 'districts',
        id: r.id,
        title: r.name,
        status: r.status,
      }))
    },
  })

  registerSearchType({
    type: 'banks',
    requiredPermission: PERMISSIONS.MASTERS_READ,
    search: async (q, limit) => {
      const rows = await prisma.bank.findMany({
        where: {
          deletedAt: null,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { accountNumber: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: limit,
        orderBy: { name: 'asc' },
        select: { id: true, name: true, accountNumber: true, status: true },
      })
      return rows.map((r) => ({
        type: 'banks',
        id: r.id,
        title: r.name,
        subtitle: r.accountNumber,
        status: r.status,
      }))
    },
  })

  registerSearchType({
    type: 'categories',
    requiredPermission: PERMISSIONS.MASTERS_READ,
    search: async (q, limit) => {
      const rows = await prisma.category.findMany({
        where: {
          deletedAt: null,
          name: { contains: q, mode: 'insensitive' },
        },
        take: limit,
        orderBy: { name: 'asc' },
        select: { id: true, name: true, status: true },
      })
      return rows.map((r) => ({
        type: 'categories',
        id: r.id,
        title: r.name,
        status: r.status,
      }))
    },
  })

  registerSearchType({
    type: 'partners',
    requiredPermission: PERMISSIONS.MASTERS_READ,
    search: async (q, limit) => {
      const rows = await prisma.partner.findMany({
        where: {
          deletedAt: null,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { contactPerson: { contains: q, mode: 'insensitive' } },
            { mobile: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: limit,
        orderBy: { name: 'asc' },
        select: { id: true, name: true, contactPerson: true, status: true },
      })
      return rows.map((r) => ({
        type: 'partners',
        id: r.id,
        title: r.name,
        subtitle: r.contactPerson ?? undefined,
        status: r.status,
      }))
    },
  })

  registerSearchType({
    type: 'bills',
    requiredPermission: PERMISSIONS.BILLS_READ,
    search: async (q, limit) => {
      const rows = await prisma.bill.findMany({
        where: {
          deletedAt: null,
          OR: [
            { reference: { contains: q, mode: 'insensitive' } },
            { siteName: { contains: q, mode: 'insensitive' } },
            { itemName: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: limit,
        orderBy: { date: 'desc' },
        select: { id: true, date: true, reference: true, siteName: true, itemName: true, status: true },
      })
      return rows.map((r) => ({
        type: 'bills',
        id: r.id,
        title: r.reference || r.itemName || r.siteName || `Bill ${formatDateOnly(r.date)}`,
        subtitle: r.siteName ?? r.itemName ?? undefined,
        status: r.status,
      }))
    },
  })

  registerSearchType({
    type: 'investments',
    requiredPermission: PERMISSIONS.INVESTMENTS_READ,
    search: async (q, limit) => {
      const rows = await prisma.investment.findMany({
        where: {
          deletedAt: null,
          OR: [
            { notes: { contains: q, mode: 'insensitive' } },
            { investor: { name: { contains: q, mode: 'insensitive' } } },
          ],
        },
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          status: true,
          notes: true,
          investor: { select: { name: true } },
        },
      })
      return rows.map((r) => ({
        type: 'investments',
        id: r.id,
        title: r.investor?.name ?? r.id.slice(0, 8),
        subtitle: r.notes ?? undefined,
        status: r.status,
      }))
    },
  })

  registerSearchType({
    type: 'loans',
    requiredPermission: PERMISSIONS.LOANS_READ,
    search: async (q, limit) => {
      const rows = await prisma.loan.findMany({
        where: {
          deletedAt: null,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { referenceNumber: { contains: q, mode: 'insensitive' } },
            { notes: { contains: q, mode: 'insensitive' } },
          ],
        },
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: { id: true, title: true, referenceNumber: true, status: true },
      })
      return rows.map((r) => ({
        type: 'loans',
        id: r.id,
        title: r.title,
        subtitle: r.referenceNumber ?? undefined,
        status: r.status,
      }))
    },
  })
}

export class GlobalSearchService {
  async search(
    req: Request,
    query: { q: string; types?: string[]; limit?: number },
  ): Promise<{ q: string; items: SearchHit[] }> {
    ensureDefaultSearchTypes()
    const q = query.q.trim()
    if (q.length < 2) {
      throw new ValidationAppError('Search query too short', [
        { field: 'q', message: 'Minimum 2 characters required' },
      ])
    }
    if (q.length > 100) {
      throw new ValidationAppError('Search query too long', [
        { field: 'q', message: 'Maximum 100 characters allowed' },
      ])
    }

    const perTypeLimit = Math.min(20, Math.max(1, query.limit ?? 8))
    const permissions = new Set(req.user?.permissions ?? [])
    const requested = query.types?.length
      ? registry.filter((h) => query.types!.includes(h.type))
      : registry

    const allowed = requested.filter((h) => permissions.has(h.requiredPermission))

    const groups = await Promise.all(allowed.map((h) => h.search(q, perTypeLimit)))
    const items = groups.flat()

    await logCommonAudit(req, AuditAction.SEARCH_QUERY, 'Search', undefined, {
      q,
      types: allowed.map((h) => h.type),
      resultCount: items.length,
    })
    await logActivity({
      req,
      category: 'user',
      action: 'search.query',
      module: 'search',
      message: `Global search: "${q}" (${items.length} hits)`,
      metadata: { types: allowed.map((h) => h.type) },
    })

    return { q, items }
  }

  listTypes(): string[] {
    ensureDefaultSearchTypes()
    return registry.map((h) => h.type)
  }
}

export const globalSearchService = new GlobalSearchService()
