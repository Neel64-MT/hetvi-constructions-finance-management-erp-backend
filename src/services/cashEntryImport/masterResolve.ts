import { randomUUID } from 'node:crypto'
import { prisma } from '../../database/prisma.client.js'
import { ConflictError, NotFoundError } from '../../shared/exceptions/AppError.js'
import {
  parseSiteComposite,
  siteCompositeLabels,
  siteParentChildKey,
} from '../common/import/siteComposite.js'
import {
  loadSecondarySiteMaps,
} from './secondarySiteResolve.js'
import { invalidateLookupsCache } from '../common/cache/index.js'
import { isNonSitePlaceholderName } from '../common/import/excelCells.js'

export { siteResolutionAlias } from '../common/import/siteComposite.js'

export type CashMasterLookupMaps = {
  categoriesByName: Map<string, { id: string; name: string }>
  subCategoriesByKey: Map<string, { id: string; categoryId: string; name: string }>
  sitesByName: Map<string, { id: string; name: string }>
  sitesByParentChild: Map<string, string>
  sitesByCompositeLabel: Map<string, string>
  secondarySitesByMainAndName: Map<string, string>
  secondarySitesByMainNameAndRefName: Map<string, string>
  secondarySiteAliasesByName: Map<string, string>
  secondarySitesByNameOnly: Map<string, { id: string; siteId: string }>
  vendorsByName: Map<string, { id: string; name: string }>
  /** Active agencies for Loan Type party resolve (Company). */
  agenciesByName: Map<string, { id: string; name: string }>
  employeesByName: Map<string, { id: string; name: string }>
  investorsByName: Map<string, { id: string; name: string }>
  siteAliasesByName: Map<string, string>
  vendorAliasesByName: Map<string, string>
  employeeAliasesByName: Map<string, string>
}

type IdNameRow = { id: string; name: string }
type SiteRow = IdNameRow & { parentSiteId: string | null; parentName: string | null }
type SiteAliasRow = { alias: string; siteId: string }
type VendorAliasRow = { alias: string; vendorId: string }
type EmployeeAliasRow = { alias: string; employeeId: string }

function norm(s: string): string {
  return s.trim().toLowerCase()
}

function hasModel(name: string): boolean {
  return Boolean((prisma as unknown as Record<string, unknown>)[name])
}

function buildSiteLookupMaps(sites: SiteRow[]): Pick<
  CashMasterLookupMaps,
  'sitesByName' | 'sitesByParentChild' | 'sitesByCompositeLabel'
> {
  const nameCounts = new Map<string, number>()
  for (const site of sites) {
    const key = norm(site.name)
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1)
  }

  const sitesByName = new Map<string, { id: string; name: string }>()
  const sitesByParentChild = new Map<string, string>()
  const sitesByCompositeLabel = new Map<string, string>()

  for (const site of sites) {
    const nameKey = norm(site.name)
    if (nameCounts.get(nameKey) === 1) {
      sitesByName.set(nameKey, { id: site.id, name: site.name })
    }

    if (site.parentName) {
      const parentChildKey = siteParentChildKey(site.parentName, site.name)
      sitesByParentChild.set(parentChildKey, site.id)
      for (const label of siteCompositeLabels(site.parentName, site.name)) {
        sitesByCompositeLabel.set(norm(label), site.id)
      }
    }
  }

  return { sitesByName, sitesByParentChild, sitesByCompositeLabel }
}

async function loadSites(): Promise<SiteRow[]> {
  if (hasModel('site')) {
    const rows = await prisma.site.findMany({
      where: { deletedAt: null, status: 'active' },
      select: {
        id: true,
        name: true,
        parentSiteId: true,
        parentSite: { select: { name: true } },
      },
    })
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      parentSiteId: row.parentSiteId,
      parentName: row.parentSite?.name ?? null,
    }))
  }
  return prisma.$queryRaw<SiteRow[]>`
    SELECT
      s.id::text AS id,
      s.name,
      s.parent_site_id::text AS "parentSiteId",
      p.name AS "parentName"
    FROM sites s
    LEFT JOIN sites p ON p.id = s.parent_site_id
    WHERE s.deleted_at IS NULL AND s.status = 'active'
  `
}

async function loadVendors(): Promise<IdNameRow[]> {
  if (hasModel('vendor')) {
    return prisma.vendor.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true },
    })
  }
  return prisma.$queryRaw<IdNameRow[]>`
    SELECT id::text AS id, name
    FROM vendors
    WHERE deleted_at IS NULL AND status = 'active'
  `
}

async function loadEmployees(): Promise<IdNameRow[]> {
  if (hasModel('employee')) {
    return prisma.employee.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true },
    })
  }
  return prisma.$queryRaw<IdNameRow[]>`
    SELECT id::text AS id, name
    FROM employees
    WHERE deleted_at IS NULL AND status = 'active'
  `
}

async function loadSiteAliases(): Promise<SiteAliasRow[]> {
  if (hasModel('siteAlias')) {
    return prisma.siteAlias.findMany({ select: { alias: true, siteId: true } })
  }
  try {
    return await prisma.$queryRaw<SiteAliasRow[]>`
      SELECT alias, site_id::text AS "siteId"
      FROM site_aliases
    `
  } catch {
    return []
  }
}

async function loadVendorAliases(): Promise<VendorAliasRow[]> {
  if (hasModel('vendorAlias')) {
    return prisma.vendorAlias.findMany({ select: { alias: true, vendorId: true } })
  }
  try {
    return await prisma.$queryRaw<VendorAliasRow[]>`
      SELECT alias, vendor_id::text AS "vendorId"
      FROM vendor_aliases
    `
  } catch {
    return []
  }
}

async function loadEmployeeAliases(): Promise<EmployeeAliasRow[]> {
  if (hasModel('employeeAlias')) {
    return prisma.employeeAlias.findMany({ select: { alias: true, employeeId: true } })
  }
  try {
    return await prisma.$queryRaw<EmployeeAliasRow[]>`
      SELECT alias, employee_id::text AS "employeeId"
      FROM employee_aliases
    `
  } catch {
    return []
  }
}

async function loadInvestors(): Promise<IdNameRow[]> {
  if (hasModel('investor')) {
    return prisma.investor.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true },
    })
  }
  return prisma.$queryRaw<IdNameRow[]>`
    SELECT id::text AS id, name
    FROM investors
    WHERE deleted_at IS NULL AND status = 'active'
  `
}

export async function loadCashMasterMaps(): Promise<CashMasterLookupMaps> {
  const [
    categories,
    subCategories,
    sites,
    vendors,
    agencies,
    employees,
    investors,
    siteAliases,
    vendorAliases,
    employeeAliases,
  ] = await Promise.all([
    prisma.category.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true },
    }),
    prisma.subCategory.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, categoryId: true },
    }),
    loadSites(),
    loadVendors(),
    prisma.agency.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true },
    }),
    loadEmployees(),
    loadInvestors(),
    loadSiteAliases(),
    loadVendorAliases(),
    loadEmployeeAliases(),
  ])

  const siteMaps = buildSiteLookupMaps(sites)
  const secondarySiteMaps = await loadSecondarySiteMaps()

  const agenciesByName = new Map<string, { id: string; name: string }>()
  for (const agency of agencies) {
    const key = agency.name.trim().toLowerCase()
    if (key && !agenciesByName.has(key)) {
      agenciesByName.set(key, { id: agency.id, name: agency.name })
    }
  }

  return {
    categoriesByName: new Map(categories.map((c) => [c.name.trim().toLowerCase(), c])),
    subCategoriesByKey: new Map(
      subCategories.map((s) => [`${s.categoryId}::${s.name.trim().toLowerCase()}`, s]),
    ),
    ...siteMaps,
    ...secondarySiteMaps,
    vendorsByName: new Map(vendors.map((v) => [v.name.trim().toLowerCase(), v])),
    agenciesByName,
    employeesByName: new Map(employees.map((e) => [e.name.trim().toLowerCase(), e])),
    investorsByName: new Map(investors.map((i) => [i.name.trim().toLowerCase(), i])),
    siteAliasesByName: new Map(siteAliases.map((a) => [a.alias.toLowerCase(), a.siteId])),
    vendorAliasesByName: new Map(vendorAliases.map((a) => [a.alias.toLowerCase(), a.vendorId])),
    employeeAliasesByName: new Map(
      employeeAliases.map((a) => [a.alias.toLowerCase(), a.employeeId]),
    ),
  }
}

export function resolveSiteId(maps: CashMasterLookupMaps, rawName: string): string | undefined {
  const trimmed = rawName.trim()
  if (!trimmed) return undefined
  const key = norm(trimmed)

  const aliasId = maps.siteAliasesByName.get(key)
  if (aliasId) return aliasId

  const compositeId = maps.sitesByCompositeLabel.get(key)
  if (compositeId) return compositeId

  const parsed = parseSiteComposite(trimmed)
  if (parsed) {
    const parentChildId = maps.sitesByParentChild.get(
      siteParentChildKey(parsed.parent, parsed.child),
    )
    if (parentChildId) return parentChildId
  }

  return maps.sitesByName.get(key)?.id
}

/**
 * Resolve Excel Site Name as a single label (never split "Amethi-2" into Amethi + 2).
 * Checks Site master first, then Reference Site master (by name or alias).
 * Ref column is Employee — not used here.
 */
export function resolveCashEntrySites(
  maps: CashMasterLookupMaps,
  siteNameRaw: string,
): { siteId?: string; refSiteId?: string } {
  if (isNonSitePlaceholderName(siteNameRaw)) return {}

  const siteName = siteNameRaw.trim()
  if (!siteName) return {}

  const siteId = resolveSiteId(maps, siteName)
  if (siteId) return { siteId, refSiteId: undefined }

  const secondary = maps.secondarySitesByNameOnly.get(norm(siteName))
  if (secondary) {
    return { siteId: secondary.siteId, refSiteId: secondary.id }
  }

  return {}
}

/** @deprecated Prefer resolveCashEntrySites(siteName) — Ref is not a site column. */
export function resolveSiteFromMainAndRef(
  maps: CashMasterLookupMaps,
  siteNameRaw: string,
  _ignoredRefRaw?: string,
): string | undefined {
  const { siteId, refSiteId } = resolveCashEntrySites(maps, siteNameRaw)
  return refSiteId ?? siteId
}

/**
 * Paymentor preferred; Ref fills in when Paymentor is empty or unresolved.
 * Both columns use the Employee master.
 */
export function resolveCashEntryEmployeeId(
  maps: CashMasterLookupMaps,
  paymentorRaw: string,
  refRaw: string,
): string | undefined {
  return resolveEmployeeId(maps, paymentorRaw) ?? resolveEmployeeId(maps, refRaw)
}

export function resolveVendorId(maps: CashMasterLookupMaps, rawName: string): string | undefined {
  const trimmed = rawName.trim()
  if (!trimmed) return undefined
  const key = norm(trimmed)
  const aliasId = maps.vendorAliasesByName.get(key)
  if (aliasId) return aliasId
  return maps.vendorsByName.get(key)?.id
}

export function resolveEmployeeId(maps: CashMasterLookupMaps, rawName: string): string | undefined {
  const trimmed = rawName.trim()
  if (!trimmed) return undefined
  const key = norm(trimmed)
  const aliasId = maps.employeeAliasesByName.get(key)
  if (aliasId) return aliasId
  return maps.employeesByName.get(key)?.id
}

async function upsertAlias(
  table: 'site_aliases' | 'vendor_aliases' | 'employee_aliases',
  alias: string,
  targetId: string,
  targetColumn: string,
) {
  const key = alias.trim().toLowerCase()
  if (hasModel(table === 'site_aliases' ? 'siteAlias' : table === 'vendor_aliases' ? 'vendorAlias' : 'employeeAlias')) {
    if (table === 'site_aliases') {
      return prisma.siteAlias.upsert({
        where: { alias: key },
        create: { alias: key, siteId: targetId },
        update: { siteId: targetId },
      })
    }
    if (table === 'vendor_aliases') {
      return prisma.vendorAlias.upsert({
        where: { alias: key },
        create: { alias: key, vendorId: targetId },
        update: { vendorId: targetId },
      })
    }
    return prisma.employeeAlias.upsert({
      where: { alias: key },
      create: { alias: key, employeeId: targetId },
      update: { employeeId: targetId },
    })
  }
  return prisma.$executeRawUnsafe(
    `INSERT INTO ${table} (id, alias, ${targetColumn}, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2::uuid, NOW(), NOW())
     ON CONFLICT (alias) DO UPDATE SET ${targetColumn} = EXCLUDED.${targetColumn}, updated_at = NOW()`,
    key,
    targetId,
  )
}

export async function upsertSiteAlias(alias: string, siteId: string) {
  return upsertAlias('site_aliases', alias, siteId, 'site_id')
}

export async function upsertVendorAlias(alias: string, vendorId: string) {
  return upsertAlias('vendor_aliases', alias, vendorId, 'vendor_id')
}

export async function upsertEmployeeAlias(alias: string, employeeId: string) {
  return upsertAlias('employee_aliases', alias, employeeId, 'employee_id')
}

async function assertActiveMaster(
  table: 'site' | 'vendor' | 'employee',
  id: string,
): Promise<void> {
  if (hasModel(table)) {
    const row =
      table === 'site'
        ? await prisma.site.findFirst({ where: { id, deletedAt: null, status: 'active' } })
        : table === 'vendor'
          ? await prisma.vendor.findFirst({ where: { id, deletedAt: null, status: 'active' } })
          : await prisma.employee.findFirst({ where: { id, deletedAt: null, status: 'active' } })
    if (!row) throw new NotFoundError(`${table} not found`)
    return
  }
  const tableName = table === 'site' ? 'sites' : table === 'vendor' ? 'vendors' : 'employees'
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id::text AS id FROM ${tableName} WHERE id = $1::uuid AND deleted_at IS NULL AND status = 'active' LIMIT 1`,
    id,
  )
  if (!rows.length) throw new NotFoundError(`${table} not found`)
}

export async function validateActiveSite(siteId: string): Promise<void> {
  await assertActiveMaster('site', siteId)
}

export async function validateActiveVendor(vendorId: string): Promise<void> {
  await assertActiveMaster('vendor', vendorId)
}

export async function validateActiveEmployee(employeeId: string): Promise<void> {
  await assertActiveMaster('employee', employeeId)
}

async function findSiteByName(name: string, parentSiteId?: string | null) {
  const trimmed = name.trim()
  if (hasModel('site')) {
    return prisma.site.findFirst({
      where: {
        deletedAt: null,
        name: { equals: trimmed, mode: 'insensitive' },
        parentSiteId: parentSiteId ?? null,
      },
    })
  }
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
    parentSiteId
      ? `SELECT id::text AS id, name, status::text AS status
         FROM sites
         WHERE deleted_at IS NULL
           AND LOWER(name) = LOWER($1)
           AND parent_site_id = $2::uuid
         LIMIT 1`
      : `SELECT id::text AS id, name, status::text AS status
         FROM sites
         WHERE deleted_at IS NULL
           AND LOWER(name) = LOWER($1)
           AND parent_site_id IS NULL
         LIMIT 1`,
    trimmed,
    ...(parentSiteId ? [parentSiteId] : []),
  )
  return rows[0] ?? null
}

async function findMasterByName(table: 'sites' | 'vendors' | 'employees', name: string) {
  const trimmed = name.trim()
  if (table === 'sites') {
    return findSiteByName(trimmed, null)
  }
  if (table === 'vendors' && hasModel('vendor')) {
    return prisma.vendor.findFirst({
      where: { deletedAt: null, name: { equals: trimmed, mode: 'insensitive' } },
    })
  }
  if (table === 'employees' && hasModel('employee')) {
    return prisma.employee.findFirst({
      where: { deletedAt: null, name: { equals: trimmed, mode: 'insensitive' } },
    })
  }
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
    `SELECT id::text AS id, name, status::text AS status
     FROM ${table}
     WHERE deleted_at IS NULL AND LOWER(name) = LOWER($1)
     LIMIT 1`,
    trimmed,
  )
  return rows[0] ?? null
}

async function createMasterRow(
  table: 'sites' | 'vendors' | 'employees',
  name: string,
  parentSiteId?: string | null,
) {
  const trimmed = name.trim()
  const id = randomUUID()
  if (table === 'sites' && hasModel('site')) {
    return prisma.site.create({
      data: {
        name: trimmed,
        ...(parentSiteId ? { parentSiteId } : {}),
      },
    })
  }
  if (table === 'vendors' && hasModel('vendor')) {
    return prisma.vendor.create({ data: { name: trimmed } })
  }
  if (table === 'employees' && hasModel('employee')) {
    return prisma.employee.create({ data: { name: trimmed } })
  }
  if (table === 'sites') {
    const rows = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
      parentSiteId
        ? `INSERT INTO sites (id, name, parent_site_id, status, created_at, updated_at)
           VALUES ($1::uuid, $2, $3::uuid, 'active', NOW(), NOW())
           RETURNING id::text AS id, name, status::text AS status`
        : `INSERT INTO sites (id, name, status, created_at, updated_at)
           VALUES ($1::uuid, $2, 'active', NOW(), NOW())
           RETURNING id::text AS id, name, status::text AS status`,
      id,
      trimmed,
      ...(parentSiteId ? [parentSiteId] : []),
    )
    return rows[0]!
  }
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
    `INSERT INTO ${table} (id, name, status, created_at, updated_at)
     VALUES ($1::uuid, $2, 'active', NOW(), NOW())
     RETURNING id::text AS id, name, status::text AS status`,
    id,
    trimmed,
  )
  return rows[0]!
}

export async function createSite(name: string, parentSiteId?: string | null) {
  const trimmed = name.trim()
  if (!trimmed) throw new ConflictError('Site name is required')
  if (parentSiteId) {
    await validateActiveSite(parentSiteId)
    const parent = await prisma.site.findFirst({
      where: { id: parentSiteId, deletedAt: null, status: 'active' },
      select: { parentSiteId: true },
    })
    if (!parent) throw new NotFoundError('Parent site not found')
    if (parent.parentSiteId) {
      throw new ConflictError('Only one level of linked sites is supported')
    }
  }
  const existing = await findSiteByName(trimmed, parentSiteId ?? null)
  if (existing) {
    await invalidateLookupsCache()
    return existing
  }
  const created = await createMasterRow('sites', trimmed, parentSiteId ?? null)
  await invalidateLookupsCache()
  return created
}

export async function createVendor(name: string) {
  const trimmed = name.trim()
  if (!trimmed) throw new ConflictError('Vendor name is required')
  const existing = await findMasterByName('vendors', trimmed)
  if (existing) return existing
  const created = await createMasterRow('vendors', trimmed)
  await invalidateLookupsCache()
  return created
}

export async function createEmployee(name: string) {
  const trimmed = name.trim()
  if (!trimmed) throw new ConflictError('Employee name is required')
  const existing = await findMasterByName('employees', trimmed)
  if (existing) {
    await invalidateLookupsCache()
    return existing
  }
  const created = await createMasterRow('employees', trimmed)
  await invalidateLookupsCache()
  return created
}

/** Create investor for cash import mapping (placeholder unique phone). */
export async function createInvestor(name: string) {
  const trimmed = name.trim()
  if (!trimmed) throw new ConflictError('Investor name is required')
  const existing = await prisma.investor.findFirst({
    where: { deletedAt: null, name: { equals: trimmed, mode: 'insensitive' } },
  })
  if (existing) {
    return { id: existing.id, name: existing.name, status: existing.status }
  }
  const phone = `import-${randomUUID().replace(/-/g, '').slice(0, 12)}`
  const created = await prisma.investor.create({
    data: {
      name: trimmed,
      phone,
      status: 'active',
    },
  })
  await invalidateLookupsCache()
  return { id: created.id, name: created.name, status: created.status }
}
