import type { Prisma } from '@prisma/client'
import { auditLogRepository } from '../../../repositories/auditLog.repository.js'
import { activityLogRepository } from '../../../repositories/activityLog.repository.js'
import { buildSkipTake, paginatedResult } from '../../../shared/utils/listQuery.js'
import { parseDateOnlySafe } from '../../../shared/utils/listQuery.js'

export type AuditListQuery = {
  page: number
  limit: number
  search?: string
  actorUserId?: string
  action?: string
  resourceType?: string
  resourceId?: string
  fromDate?: string
  toDate?: string
  sortBy?: 'createdAt' | 'action'
  sortOrder?: 'asc' | 'desc'
}

export type ActivityListQuery = {
  page: number
  limit: number
  search?: string
  category?: 'user' | 'api' | 'system'
  actorUserId?: string
  action?: string
  module?: string
  fromDate?: string
  toDate?: string
  sortBy?: 'createdAt' | 'action'
  sortOrder?: 'asc' | 'desc'
}

export class AuditQueryService {
  async list(query: AuditListQuery) {
    const search = query.search?.trim()
    const from = parseDateOnlySafe(query.fromDate)
    const to = parseDateOnlySafe(query.toDate)
    const where: Prisma.AuditLogWhereInput = {
      NOT: { action: 'auth.refresh' },
      ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
      ...(query.resourceType ? { resourceType: query.resourceType } : {}),
      ...(query.resourceId ? { resourceId: query.resourceId } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: from } : {}),
              ...(to ? { lte: new Date(to.getTime() + 86_399_999) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: 'insensitive' } },
              { resourceType: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    }
    const { skip, take } = buildSkipTake(query.page, query.limit)
    const sortBy = query.sortBy ?? 'createdAt'
    const sortOrder = query.sortOrder ?? 'desc'
    const [rows, total] = await auditLogRepository.list(where, skip, take, { [sortBy]: sortOrder })
    return paginatedResult(
      rows.map((r) => ({
        id: r.id,
        actorUserId: r.actorUserId,
        actor: r.actor
          ? { id: r.actor.id, name: r.actor.name, email: r.actor.email }
          : null,
        action: r.action,
        resourceType: r.resourceType,
        resourceId: r.resourceId,
        previousValue: r.previousValue,
        newValue: r.newValue,
        metadata: r.metadata,
        ipAddress: r.ipAddress,
        userAgent: r.userAgent,
        createdAt: r.createdAt.toISOString(),
      })),
      query.page,
      query.limit,
      total,
    )
  }
}

export class ActivityQueryService {
  async list(query: ActivityListQuery) {
    const search = query.search?.trim()
    const from = parseDateOnlySafe(query.fromDate)
    const to = parseDateOnlySafe(query.toDate)
    const where: Prisma.ActivityLogWhereInput = {
      NOT: { action: 'auth.refresh' },
      ...(query.category ? { category: query.category } : {}),
      ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
      ...(query.module ? { module: query.module } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: from } : {}),
              ...(to ? { lte: new Date(to.getTime() + 86_399_999) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: 'insensitive' } },
              { message: { contains: search, mode: 'insensitive' } },
              { module: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    }
    const { skip, take } = buildSkipTake(query.page, query.limit)
    const sortBy = query.sortBy ?? 'createdAt'
    const sortOrder = query.sortOrder ?? 'desc'
    const [rows, total] = await activityLogRepository.list(where, skip, take, {
      [sortBy]: sortOrder,
    })
    return paginatedResult(
      rows.map((r) => ({
        id: r.id,
        actorUserId: r.actorUserId,
        actor: r.actor
          ? { id: r.actor.id, name: r.actor.name, email: r.actor.email }
          : null,
        category: r.category,
        action: r.action,
        module: r.module,
        resourceType: r.resourceType,
        resourceId: r.resourceId,
        message: r.message,
        metadata: r.metadata,
        ipAddress: r.ipAddress,
        userAgent: r.userAgent,
        createdAt: r.createdAt.toISOString(),
      })),
      query.page,
      query.limit,
      total,
    )
  }
}

export const auditQueryService = new AuditQueryService()
export const activityQueryService = new ActivityQueryService()
