import type { Prisma } from '@prisma/client'
import type { Request } from 'express'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { auditLogRepository } from '../../repositories/auditLog.repository.js'
import { getClientIp } from '../utils/index.js'

export async function logCommonAudit(
  req: Request | undefined,
  action: AuditAction | string,
  resourceType: string,
  resourceId?: string,
  metadata?: Record<string, unknown>,
  previousValue?: Record<string, unknown> | null,
  newValue?: Record<string, unknown> | null,
): Promise<void> {
  await auditLogRepository.create({
    actorUserId: req?.user?.id,
    action,
    resourceType,
    resourceId,
    previousValue: (previousValue ?? undefined) as Prisma.InputJsonValue | undefined,
    newValue: (newValue ?? undefined) as Prisma.InputJsonValue | undefined,
    metadata: (metadata ?? {}) as Prisma.InputJsonValue,
    ipAddress: req ? getClientIp(req) : undefined,
    userAgent: req?.get('user-agent') ?? undefined,
  })
}
