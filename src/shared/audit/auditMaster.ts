import type { Prisma } from '@prisma/client'
import type { Request } from 'express'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { auditLogRepository } from '../../repositories/auditLog.repository.js'
import { invalidateLookupsCache } from '../../services/common/cache/index.js'
import { getClientIp } from '../utils/index.js'

const LOOKUP_RESOURCE_TYPES = new Set([
  'district',
  'agency',
  'category',
  'sub_category',
  'subCategory',
  'bank',
  'role',
  'partner',
])

export async function logMasterAudit(
  req: Request,
  action: AuditAction,
  resourceType: string,
  resourceId?: string,
  metadata?: Record<string, unknown>,
  previousValue?: Record<string, unknown> | null,
  newValue?: Record<string, unknown> | null,
): Promise<void> {
  const actorUserId = req.user?.id
  await auditLogRepository.create({
    actorUserId,
    action,
    resourceType,
    resourceId,
    previousValue: (previousValue ?? undefined) as Prisma.InputJsonValue | undefined,
    newValue: (newValue ?? undefined) as Prisma.InputJsonValue | undefined,
    metadata: (metadata ?? {}) as Prisma.InputJsonValue,
    ipAddress: getClientIp(req),
    userAgent: req.get('user-agent') ?? undefined,
  })
  if (LOOKUP_RESOURCE_TYPES.has(resourceType)) {
    void invalidateLookupsCache()
  }
}
