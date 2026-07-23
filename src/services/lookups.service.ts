import { prisma } from '../database/prisma.client.js'
import { CACHE_KEYS } from './common/cache/cacheProvider.js'
import { defaultTtlMs, getCache, invalidateLookupsCache } from './common/cache/index.js'

export type LookupItem = {
  id: string
  name: string
  status: string
  districtId?: string
  categoryId?: string
}

export type MasterLookupsBundle = {
  banks: LookupItem[]
  districts: LookupItem[]
  agencies: Array<LookupItem & { districtId: string }>
  categories: LookupItem[]
  subCategories: Array<LookupItem & { categoryId: string }>
  roles: Array<{ id: string; code: string; name: string; isActive: boolean }>
}

const active = { deletedAt: null, status: 'active' as const }

export class LookupsService {
  async getMasterLookups(): Promise<MasterLookupsBundle> {
    const cache = getCache()
    const hit = await cache.get<MasterLookupsBundle>(CACHE_KEYS.lookupsMasters)
    if (hit) return hit

    const [banks, districts, agencies, categories, subCategories, roles] = await Promise.all([
      prisma.bank.findMany({
        where: active,
        select: { id: true, name: true, status: true },
        orderBy: { name: 'asc' },
      }),
      prisma.district.findMany({
        where: active,
        select: { id: true, name: true, status: true },
        orderBy: { name: 'asc' },
      }),
      prisma.agency.findMany({
        where: active,
        select: { id: true, name: true, status: true, districtId: true },
        orderBy: { name: 'asc' },
      }),
      prisma.category.findMany({
        where: active,
        select: { id: true, name: true, status: true },
        orderBy: { name: 'asc' },
      }),
      prisma.subCategory.findMany({
        where: active,
        select: { id: true, name: true, status: true, categoryId: true },
        orderBy: { name: 'asc' },
      }),
      prisma.role.findMany({
        where: { deletedAt: null, isActive: true },
        select: { id: true, code: true, name: true, isActive: true },
        orderBy: { name: 'asc' },
      }),
    ])

    const bundle: MasterLookupsBundle = {
      banks,
      districts,
      agencies,
      categories,
      subCategories,
      roles,
    }
    await cache.set(CACHE_KEYS.lookupsMasters, bundle, defaultTtlMs())
    return bundle
  }

  async invalidate(): Promise<void> {
    await invalidateLookupsCache()
  }
}

export const lookupsService = new LookupsService()
