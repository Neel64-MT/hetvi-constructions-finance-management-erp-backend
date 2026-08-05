import { randomUUID } from 'node:crypto'
import { prisma } from '../../database/prisma.client.js'
import { ConflictError, NotFoundError } from '../../shared/exceptions/AppError.js'
import { invalidateLookupsCache } from '../common/cache/index.js'
import { siteResolutionAlias } from '../common/import/siteComposite.js'

type SecondarySiteRow = {
  id: string
  name: string
  siteId: string
  mainSiteName: string | null
}

type SecondarySiteAliasRow = { alias: string; secondarySiteId: string }

function norm(s: string): string {
  return s.trim().toLowerCase()
}

function hasModel(name: string): boolean {
  return Boolean((prisma as unknown as Record<string, unknown>)[name])
}

export type SecondarySiteLookupMaps = {
  secondarySitesByMainAndName: Map<string, string>
  secondarySitesByMainNameAndRefName: Map<string, string>
  secondarySiteAliasesByName: Map<string, string>
  /** Unique reference-site name → { id, siteId }. Ambiguous names omitted. */
  secondarySitesByNameOnly: Map<string, { id: string; siteId: string }>
}

async function loadSecondarySites(): Promise<SecondarySiteRow[]> {
  if (hasModel('secondarySite')) {
    const rows = await prisma.secondarySite.findMany({
      where: { deletedAt: null, status: 'active' },
      select: {
        id: true,
        name: true,
        siteId: true,
        site: { select: { name: true } },
      },
    })
    return rows.map((row: { id: string; name: string; siteId: string; site: { name: string } }) => ({
      id: row.id,
      name: row.name,
      siteId: row.siteId,
      mainSiteName: row.site.name,
    }))
  }
  try {
    return await prisma.$queryRaw<SecondarySiteRow[]>`
      SELECT
        ss.id::text AS id,
        ss.name,
        ss.site_id::text AS "siteId",
        s.name AS "mainSiteName"
      FROM secondary_sites ss
      INNER JOIN sites s ON s.id = ss.site_id
      WHERE ss.deleted_at IS NULL AND ss.status = 'active'
    `
  } catch {
    return []
  }
}

async function loadSecondarySiteAliases(): Promise<SecondarySiteAliasRow[]> {
  if (hasModel('secondarySiteAlias')) {
    return prisma.secondarySiteAlias.findMany({
      select: { alias: true, secondarySiteId: true },
    })
  }
  try {
    return await prisma.$queryRaw<SecondarySiteAliasRow[]>`
      SELECT alias, secondary_site_id::text AS "secondarySiteId"
      FROM secondary_site_aliases
    `
  } catch {
    return []
  }
}

export function buildSecondarySiteLookupMaps(
  secondarySites: SecondarySiteRow[],
  secondarySiteAliases: SecondarySiteAliasRow[],
): SecondarySiteLookupMaps {
  const secondarySitesByMainAndName = new Map<string, string>()
  const secondarySitesByMainNameAndRefName = new Map<string, string>()
  const nameCounts = new Map<string, { id: string; siteId: string; count: number }>()

  for (const row of secondarySites) {
    secondarySitesByMainAndName.set(`${row.siteId}::${norm(row.name)}`, row.id)
    if (row.mainSiteName) {
      secondarySitesByMainNameAndRefName.set(
        `${norm(row.mainSiteName)}::${norm(row.name)}`,
        row.id,
      )
    }
    const nameKey = norm(row.name)
    const existing = nameCounts.get(nameKey)
    if (!existing) {
      nameCounts.set(nameKey, { id: row.id, siteId: row.siteId, count: 1 })
    } else {
      existing.count += 1
    }
  }

  const secondarySitesByNameOnly = new Map<string, { id: string; siteId: string }>()
  for (const [nameKey, row] of nameCounts) {
    if (row.count === 1) {
      secondarySitesByNameOnly.set(nameKey, { id: row.id, siteId: row.siteId })
    }
  }
  const byId = new Map(secondarySites.map((row) => [row.id, row]))
  for (const aliasRow of secondarySiteAliases) {
    const target = byId.get(aliasRow.secondarySiteId)
    if (target) {
      secondarySitesByNameOnly.set(norm(aliasRow.alias), {
        id: target.id,
        siteId: target.siteId,
      })
    }
  }

  return {
    secondarySitesByMainAndName,
    secondarySitesByMainNameAndRefName,
    secondarySiteAliasesByName: new Map(
      secondarySiteAliases.map((a) => [a.alias.toLowerCase(), a.secondarySiteId]),
    ),
    secondarySitesByNameOnly,
  }
}

export async function loadSecondarySiteMaps(): Promise<SecondarySiteLookupMaps> {
  const [secondarySites, secondarySiteAliases] = await Promise.all([
    loadSecondarySites(),
    loadSecondarySiteAliases(),
  ])
  return buildSecondarySiteLookupMaps(secondarySites, secondarySiteAliases)
}

export function resolveSecondarySiteId(
  maps: SecondarySiteLookupMaps,
  opts: { mainSiteId?: string; mainSiteName?: string; refName: string },
): string | undefined {
  const ref = opts.refName.trim()
  if (!ref) return undefined
  const refKey = norm(ref)

  if (opts.mainSiteName) {
    const aliasKey = norm(siteResolutionAlias(opts.mainSiteName, ref))
    const aliasId = maps.secondarySiteAliasesByName.get(aliasKey)
    if (aliasId) return aliasId

    const byName = maps.secondarySitesByMainNameAndRefName.get(
      `${norm(opts.mainSiteName)}::${refKey}`,
    )
    if (byName) return byName
  }

  if (opts.mainSiteId) {
    const bySiteId = maps.secondarySitesByMainAndName.get(`${opts.mainSiteId}::${refKey}`)
    if (bySiteId) return bySiteId
  }

  return undefined
}

async function findSecondarySiteByName(siteId: string, name: string) {
  const trimmed = name.trim()
  if (hasModel('secondarySite')) {
    return prisma.secondarySite.findFirst({
      where: {
        deletedAt: null,
        siteId,
        name: { equals: trimmed, mode: 'insensitive' },
      },
    })
  }
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
    `SELECT id::text AS id, name, status::text AS status
     FROM secondary_sites
     WHERE deleted_at IS NULL AND site_id = $1::uuid AND LOWER(name) = LOWER($2)
     LIMIT 1`,
    siteId,
    trimmed,
  )
  return rows[0] ?? null
}

export async function validateActiveSecondarySite(secondarySiteId: string): Promise<void> {
  if (hasModel('secondarySite')) {
    const row = await prisma.secondarySite.findFirst({
      where: { id: secondarySiteId, deletedAt: null, status: 'active' },
    })
    if (!row) throw new NotFoundError('Secondary site not found')
    return
  }
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
    `SELECT id::text AS id FROM secondary_sites
     WHERE id = $1::uuid AND deleted_at IS NULL AND status = 'active' LIMIT 1`,
    secondarySiteId,
  )
  if (!rows.length) throw new NotFoundError('Secondary site not found')
}

export async function upsertSecondarySiteAlias(alias: string, secondarySiteId: string) {
  const key = alias.trim().toLowerCase()
  if (hasModel('secondarySiteAlias')) {
    return prisma.secondarySiteAlias.upsert({
      where: { alias: key },
      create: { alias: key, secondarySiteId },
      update: { secondarySiteId },
    })
  }
  return prisma.$executeRawUnsafe(
    `INSERT INTO secondary_site_aliases (id, alias, secondary_site_id, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2::uuid, NOW(), NOW())
     ON CONFLICT (alias) DO UPDATE SET secondary_site_id = EXCLUDED.secondary_site_id, updated_at = NOW()`,
    key,
    secondarySiteId,
  )
}

export async function createSecondarySite(name: string, siteId: string) {
  const trimmed = name.trim()
  if (!trimmed) throw new ConflictError('Secondary site name is required')
  if (!siteId) throw new ConflictError('Main site is required for a secondary site')

  const mainSite = await prisma.site.findFirst({
    where: { id: siteId, deletedAt: null, status: 'active' },
  })
  if (!mainSite) throw new NotFoundError('Main site not found')

  const existing = await findSecondarySiteByName(siteId, trimmed)
  if (existing) return existing

  if (hasModel('secondarySite')) {
    const row = await prisma.secondarySite.create({ data: { name: trimmed, siteId } })
    await invalidateLookupsCache()
    return row
  }

  const id = randomUUID()
  const rows = await prisma.$queryRawUnsafe<Array<{ id: string; name: string; status: string }>>(
    `INSERT INTO secondary_sites (id, name, site_id, status, created_at, updated_at)
     VALUES ($1::uuid, $2, $3::uuid, 'active', NOW(), NOW())
     RETURNING id::text AS id, name, status::text AS status`,
    id,
    trimmed,
    siteId,
  )
  await invalidateLookupsCache()
  return rows[0]!
}

export async function loadSecondarySitesForLookups(): Promise<
  Array<{ id: string; name: string; status: string; siteId: string }>
> {
  const rows = await loadSecondarySites()
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    status: 'active',
    siteId: row.siteId,
  }))
}
