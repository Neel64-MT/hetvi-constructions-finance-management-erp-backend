import type { NextFunction, Request, Response } from 'express'
import type { RoleCode } from '../constants/permissions.js'
import { userRepository } from '../repositories/user.repository.js'
import { AuthenticationError } from '../shared/exceptions/AppError.js'
import { CACHE_KEYS } from '../services/common/cache/cacheProvider.js'
import { defaultTtlMs, getCache } from '../services/common/cache/index.js'
import { permissionService } from '../services/permission.service.js'
import { tokenService } from '../services/token.service.js'

type CachedSession = {
  id: string
  email: string
  name: string
  isActive: boolean
  roles: RoleCode[]
  permissions: string[]
  tokenVersion: number
}

async function loadSession(userId: string): Promise<CachedSession | null> {
  const cache = getCache()
  const key = CACHE_KEYS.userSession(userId)
  const hit = await cache.get<CachedSession>(key)
  if (hit && typeof hit.tokenVersion === 'number') return hit

  const user = await userRepository.findById(userId)
  if (!user || !user.isActive) return null

  const roleCodes = user.userRoles.map((ur) => ur.role.code as RoleCode)
  const permissions = await permissionService.getPermissionsForRoles(roleCodes)
  const session: CachedSession = {
    id: user.id,
    email: user.email,
    name: user.name,
    isActive: user.isActive,
    roles: roleCodes,
    permissions,
    tokenVersion: user.tokenVersion,
  }
  // Cap session cache at access-token window (default 15m) or default TTL, whichever smaller-ish
  const ttl = Math.min(defaultTtlMs(), 60_000)
  await cache.set(key, session, ttl)
  return session
}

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
    const session = await loadSession(payload.sub)
    if (!session || !session.isActive) {
      throw new AuthenticationError('User is inactive or not found')
    }

    if (payload.tv !== session.tokenVersion) {
      throw new AuthenticationError('Access token has been revoked')
    }

    req.user = {
      id: session.id,
      email: session.email,
      name: session.name,
      roles: session.roles,
      permissions: session.permissions,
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
