import type { Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export class AuditLogRepository {
  create(data: {
    actorUserId?: string
    action: string
    resourceType: string
    resourceId?: string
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
        metadata: data.metadata ?? {},
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
      },
    })
  }
}

export const auditLogRepository = new AuditLogRepository()
