import type { ActivityCategory, Prisma } from '@prisma/client'
import type { Request } from 'express'
import { activityLogRepository } from '../../../repositories/activityLog.repository.js'
import { getClientIp } from '../../../shared/utils/index.js'

export type LogActivityInput = {
  req?: Request
  actorUserId?: string
  category: ActivityCategory
  action: string
  module?: string
  resourceType?: string
  resourceId?: string
  message: string
  metadata?: Record<string, unknown>
}

export async function logActivity(input: LogActivityInput): Promise<void> {
  try {
    await activityLogRepository.create({
      actorUserId: input.actorUserId ?? input.req?.user?.id,
      category: input.category,
      action: input.action,
      module: input.module,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      message: input.message.slice(0, 1024),
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
      ipAddress: input.req ? getClientIp(input.req) : undefined,
      userAgent: input.req?.get('user-agent') ?? undefined,
    })
  } catch {
    // Activity logging must never break the primary request path
  }
}
