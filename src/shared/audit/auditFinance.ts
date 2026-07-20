import type { Prisma } from '@prisma/client'
import type { Request } from 'express'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { auditLogRepository } from '../../repositories/auditLog.repository.js'
import { getClientIp } from '../utils/index.js'

export async function logFinanceAudit(
  req: Request,
  action: AuditAction,
  resourceType: string,
  resourceId?: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  const actorUserId = req.user?.id
  await auditLogRepository.create({
    actorUserId,
    action,
    resourceType,
    resourceId,
    metadata: (metadata ?? {}) as Prisma.InputJsonValue,
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent') ?? undefined,
  })
}
