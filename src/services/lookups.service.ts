import { prisma } from '../database/prisma.client.js'
import { CACHE_KEYS } from './common/cache/cacheProvider.js'
import { defaultTtlMs, getCache, invalidateLookupsCache } from './common/cache/index.js'

export type LookupItem = {
  id: string
  name: string
  status: string
  districtId?: string | null
  categoryId?: string
  parentSiteId?: string | null
}

export type MasterLookupsBundle = {
  banks: LookupItem[]
  districts: LookupItem[]
  agencies: Array<LookupItem & { districtId: string | null }>
  categories: LookupItem[]
  subCategories: Array<LookupItem & { categoryId: string }>
  sites: LookupItem[]
  secondarySites: Array<LookupItem & { siteId: string }>
  vendors: LookupItem[]
  employees: LookupItem[]
  partners: LookupItem[]
  roles: Array<{ id: string; code: string; name: string; isActive: boolean }>
}

const active = { deletedAt: null, status: 'active' as const }

function hasModel(name: string): boolean {
  return Boolean((prisma as unknown as Record<string, unknown>)[name])
}

async function loadLookupSecondarySites(): Promise<Array<LookupItem & { siteId: string }>> {
  if (hasModel('secondarySite')) {
    return prisma.secondarySite.findMany({
      where: active,
      select: { id: true, name: true, status: true, siteId: true },
      orderBy: { name: 'asc' },
    })
  }
  try {
    return await prisma.$queryRaw<Array<LookupItem & { siteId: string }>>`
      SELECT id::text AS id, name, status::text AS status, site_id::text AS "siteId"
      FROM secondary_sites
      WHERE deleted_at IS NULL AND status = 'active'
      ORDER BY name ASC
    `
  } catch {
    return []
  }
}

async function loadLookupSites(): Promise<LookupItem[]> {
  if (hasModel('site')) {
    return prisma.site.findMany({
      where: active,
      select: { id: true, name: true, status: true, parentSiteId: true },
      orderBy: { name: 'asc' },
    })
  }
  return prisma.$queryRaw<LookupItem[]>`
    SELECT id::text AS id, name, status::text AS status, parent_site_id::text AS "parentSiteId"
    FROM sites
    WHERE deleted_at IS NULL AND status = 'active'
    ORDER BY name ASC
  `
}

async function loadLookupVendors(): Promise<LookupItem[]> {
  if (hasModel('vendor')) {
    return prisma.vendor.findMany({
      where: active,
      select: { id: true, name: true, status: true },
      orderBy: { name: 'asc' },
    })
  }
  return prisma.$queryRaw<LookupItem[]>`
    SELECT id::text AS id, name, status::text AS status
    FROM vendors
    WHERE deleted_at IS NULL AND status = 'active'
    ORDER BY name ASC
  `
}

async function loadLookupEmployees(): Promise<LookupItem[]> {
  if (hasModel('employee')) {
    return prisma.employee.findMany({
      where: active,
      select: { id: true, name: true, status: true },
      orderBy: { name: 'asc' },
    })
  }
  return prisma.$queryRaw<LookupItem[]>`
    SELECT id::text AS id, name, status::text AS status
    FROM employees
    WHERE deleted_at IS NULL AND status = 'active'
    ORDER BY name ASC
  `
}

export class LookupsService {
  async getMasterLookups(): Promise<MasterLookupsBundle> {
    const cache = getCache()
    const hit = await cache.get<MasterLookupsBundle>(CACHE_KEYS.lookupsMasters)
    if (hit) return hit

    const [banks, districts, agencies, categories, subCategories, sites, secondarySites, vendors, employees, partners, roles] =
      await Promise.all([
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
      loadLookupSites(),
      loadLookupSecondarySites(),
      loadLookupVendors(),
      loadLookupEmployees(),
      prisma.partner.findMany({
        where: active,
        select: { id: true, name: true, status: true },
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
      sites,
      secondarySites,
      vendors,
      employees,
      partners,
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
