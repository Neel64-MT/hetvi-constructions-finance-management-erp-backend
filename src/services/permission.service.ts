import type { RoleCode } from '../constants/permissions.js'
import { prisma } from '../database/prisma.client.js'
import { CACHE_KEYS } from './common/cache/cacheProvider.js'
import { defaultTtlMs, getCache } from './common/cache/index.js'

export class PermissionService {
  async getPermissionsForRoles(roleCodes: RoleCode[]): Promise<string[]> {
    if (roleCodes.length === 0) return []

    const cache = getCache()
    const cacheKey = CACHE_KEYS.permissions(roleCodes)
    const hit = await cache.get<string[]>(cacheKey)
    if (hit) return hit

    const roles = await prisma.role.findMany({
      where: { code: { in: roleCodes }, deletedAt: null },
      include: {
        rolePermissions: {
          include: { permission: true },
        },
      },
    })

    const permissions = new Set<string>()
    for (const role of roles) {
      for (const rp of role.rolePermissions) {
        permissions.add(rp.permission.code)
      }
    }

    const list = [...permissions]
    await cache.set(cacheKey, list, defaultTtlMs())
    return list
  }

  async clearCache(): Promise<void> {
    await getCache().delByPrefix('perm:roles:')
  }
}

export const permissionService = new PermissionService()
