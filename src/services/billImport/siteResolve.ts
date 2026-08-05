import { prisma } from '../../database/prisma.client.js'
import type { AgencyAliasMap } from './types.js'

/** Site lookup for Excel Site names (alias map values are site IDs). */
export type SiteLookupMaps = {
  sitesByName: Map<string, { id: string; name: string }>
  sitesById: Map<string, { id: string; name: string }>
  aliasToSiteId: AgencyAliasMap
}

function norm(s: string): string {
  return s.trim().toLowerCase()
}

export async function loadSiteLookupMaps(aliasMap: AgencyAliasMap = {}): Promise<SiteLookupMaps> {
  const [sites, aliases] = await Promise.all([
    prisma.site.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true },
    }),
    prisma.siteAlias.findMany({ select: { alias: true, siteId: true } }),
  ])

  const sitesByName = new Map(sites.map((s) => [norm(s.name), { id: s.id, name: s.name }]))
  const sitesById = new Map(sites.map((s) => [s.id, { id: s.id, name: s.name }]))

  const aliasToSiteId: AgencyAliasMap = { ...aliasMap }
  for (const a of aliases) {
    const key = norm(a.alias)
    if (key && !aliasToSiteId[key]) aliasToSiteId[key] = a.siteId
  }

  return { sitesByName, sitesById, aliasToSiteId }
}

/** Resolve an Excel Site name to the Site master (alias first, then exact name). */
export function resolveSite(
  siteName: string,
  maps: SiteLookupMaps,
): { id: string; name: string } | undefined {
  const key = norm(siteName)
  if (!key) return undefined
  const aliasId = maps.aliasToSiteId[key]
  if (aliasId) return maps.sitesById.get(aliasId)
  return maps.sitesByName.get(key)
}

/** Parse stored job mapping for site aliases. */
export function parseSiteAliasMap(raw: unknown): AgencyAliasMap {
  if (!raw || typeof raw !== 'object') return {}
  const o = raw as { siteAliases?: Record<string, string> }
  if (!o.siteAliases || typeof o.siteAliases !== 'object') return {}
  const out: AgencyAliasMap = {}
  for (const [k, v] of Object.entries(o.siteAliases)) {
    if (typeof v === 'string' && v) out[norm(k)] = v
  }
  return out
}

export async function validateActiveSite(siteId: string): Promise<void> {
  const row = await prisma.site.findFirst({
    where: { id: siteId, deletedAt: null, status: 'active' },
    select: { id: true },
  })
  if (!row) throw new Error('Site not found or inactive')
}
