import type { NextFunction, Request, Response } from 'express'
import type { RoleCode } from '../constants/permissions.js'
import type { PermissionCode } from '../constants/permissions.js'
import { AuthorizationError } from '../shared/exceptions/AppError.js'

export function requireRoles(...roles: RoleCode[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AuthorizationError('Authentication required'))
      return
    }
    const hasRole = req.user.roles.some((role) => roles.includes(role))
    if (!hasRole) {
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
      next(new AuthorizationError('Insufficient permissions'))
      return
    }
    next()
  }
}
