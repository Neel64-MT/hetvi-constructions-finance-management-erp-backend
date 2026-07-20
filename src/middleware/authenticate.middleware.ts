import type { NextFunction, Request, Response } from 'express'
import type { RoleCode } from '../constants/permissions.js'
import { userRepository } from '../repositories/user.repository.js'
import { AuthenticationError } from '../shared/exceptions/AppError.js'
import { permissionService } from '../services/permission.service.js'
import { tokenService } from '../services/token.service.js'

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const header = req.header('authorization')
    if (!header?.startsWith('Bearer ')) {
      throw new AuthenticationError('Missing access token')
    }

    const token = header.slice('Bearer '.length).trim()
    if (!token) {
      throw new AuthenticationError('Missing access token')
    }

    const payload = tokenService.verifyAccessToken(token)
    const user = await userRepository.findById(payload.sub)
    if (!user || !user.isActive) {
      throw new AuthenticationError('User is inactive or not found')
    }

    const roleCodes = user.userRoles.map((ur) => ur.role.code as RoleCode)
    const permissions = await permissionService.getPermissionsForRoles(roleCodes)

    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      roles: roleCodes,
      permissions,
    }
    next()
  } catch (err) {
    next(err)
  }
}

export function optionalAuthenticate(req: Request, _res: Response, next: NextFunction): void {
  const header = req.header('authorization')
  if (!header?.startsWith('Bearer ')) {
    next()
    return
  }
  authenticate(req, _res, next).catch(next)
}
