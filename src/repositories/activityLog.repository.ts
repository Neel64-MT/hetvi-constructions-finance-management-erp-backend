import type { ActivityCategory, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export class ActivityLogRepository {
  create(data: {
    actorUserId?: string
    category: ActivityCategory
    action: string
    module?: string
    resourceType?: string
    resourceId?: string
    message: string
    metadata?: Prisma.InputJsonValue
    ipAddress?: string
    userAgent?: string
  }) {
    return prisma.activityLog.create({
      data: {
        actorUserId: data.actorUserId,
        category: data.category,
        action: data.action,
        module: data.module,
        resourceType: data.resourceType,
        resourceId: data.resourceId,
        message: data.message,
        metadata: data.metadata ?? {},
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
      },
    })
  }

  list(
    where: Prisma.ActivityLogWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.ActivityLogOrderByWithRelationInput,
  ) {
    return prisma.$transaction([
      prisma.activityLog.findMany({
        where,
        skip,
        take,
        orderBy,
        include: {
          actor: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.activityLog.count({ where }),
    ])
  }
}

export const activityLogRepository = new ActivityLogRepository()
