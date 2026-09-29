import type { NextFunction, Request, Response } from 'express'
import type { RoleCode } from '../constants/permissions.js'
import type { PermissionCode } from '../constants/permissions.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { auditLogRepository } from '../repositories/auditLog.repository.js'
import { AuthorizationError } from '../shared/exceptions/AppError.js'
import { getClientIp } from '../shared/utils/index.js'

function logAuthzDenied(req: Request, reason: string, missing?: string[]): void {
  void auditLogRepository
    .create({
      actorUserId: req.user?.id,
      action: AuditAction.AUTH_AUTHORIZATION_DENIED,
      resourceType: 'authz',
      resourceId: req.user?.id,
      metadata: {
        reason,
        missing,
        method: req.method,
        path: req.originalUrl,
      },
      ipAddress: getClientIp(req),
      userAgent: req.get('user-agent') ?? undefined,
    })
    .catch(() => undefined)
}

export function requireRoles(...roles: RoleCode[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AuthorizationError('Authentication required'))
      return
    }
    const hasRole = req.user.roles.some((role) => roles.includes(role))
    if (!hasRole) {
      logAuthzDenied(req, 'insufficient_role', roles)
      next(new AuthorizationError('Insufficient role'))
      return
    }
    next()
  }
}

export function requirePermissions(...permissions: PermissionCode[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AuthorizationError('Authentication required'))
      return
    }
    const missing = permissions.filter((p) => !req.user!.permissions.includes(p))
    if (missing.length > 0) {
      logAuthzDenied(req, 'insufficient_permissions', missing)
      next(new AuthorizationError('Insufficient permissions'))
      return
    }
    next()
  }
}
