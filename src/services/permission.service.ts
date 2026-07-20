import { prisma } from '../database/prisma.client.js'
import type { RoleCode } from '../constants/permissions.js'

type CacheEntry = { permissions: string[]; expiresAt: number }

const cache = new Map<string, CacheEntry>()
const CACHE_TTL_MS = 60_000

export class PermissionService {
  async getPermissionsForRoles(roleCodes: RoleCode[]): Promise<string[]> {
    if (roleCodes.length === 0) return []

    const cacheKey = roleCodes.slice().sort().join(',')
    const hit = cache.get(cacheKey)
    if (hit && hit.expiresAt > Date.now()) {
      return hit.permissions
    }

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
    cache.set(cacheKey, { permissions: list, expiresAt: Date.now() + CACHE_TTL_MS })
    return list
  }

  clearCache(): void {
    cache.clear()
  }
}

export const permissionService = new PermissionService()
