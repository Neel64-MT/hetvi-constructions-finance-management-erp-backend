import type { Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export class AuditLogRepository {
  create(data: {
    actorUserId?: string
    action: string
    resourceType: string
    resourceId?: string
    previousValue?: Prisma.InputJsonValue
    newValue?: Prisma.InputJsonValue
    metadata?: Prisma.InputJsonValue
    ipAddress?: string
    userAgent?: string
  }) {
    return prisma.auditLog.create({
      data: {
        actorUserId: data.actorUserId,
        action: data.action,
        resourceType: data.resourceType,
        resourceId: data.resourceId,
        previousValue: data.previousValue ?? undefined,
        newValue: data.newValue ?? undefined,
        metadata: data.metadata ?? {},
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
      },
    })
  }

  list(
    where: Prisma.AuditLogWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.AuditLogOrderByWithRelationInput,
  ) {
    return prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        skip,
        take,
        orderBy,
        include: {
          actor: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ])
  }
}

export const auditLogRepository = new AuditLogRepository()
