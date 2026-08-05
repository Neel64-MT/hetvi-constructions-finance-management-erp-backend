import { prisma } from '../../database/prisma.client.js'
import type { AgencyAliasMap, UnresolvedAgencyAlias } from './types.js'

/** Vendor lookup for Excel Party names (alias map values are vendor IDs). */
export type VendorLookupMaps = {
  vendorsByName: Map<string, { id: string; name: string }>
  aliasToVendorId: AgencyAliasMap
}

function norm(s: string): string {
  return s.trim().toLowerCase()
}

export async function loadVendorLookupMaps(aliasMap: AgencyAliasMap = {}): Promise<VendorLookupMaps> {
  const [vendors, aliases] = await Promise.all([
    prisma.vendor.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true },
    }),
    prisma.vendorAlias.findMany({
      select: { alias: true, vendorId: true },
    }),
  ])

  const vendorsByName = new Map(
    vendors.map((v) => [norm(v.name), { id: v.id, name: v.name }]),
  )

  const aliasToVendorId: AgencyAliasMap = { ...aliasMap }
  for (const a of aliases) {
    const key = norm(a.alias)
    if (key && !aliasToVendorId[key]) aliasToVendorId[key] = a.vendorId
  }

  const aliasIds = [...new Set(Object.values(aliasToVendorId))]
  for (const id of aliasIds) {
    const v = vendors.find((row) => row.id === id)
    if (v && !vendorsByName.has(norm(v.name))) {
      vendorsByName.set(norm(v.name), { id: v.id, name: v.name })
    }
  }

  return { vendorsByName, aliasToVendorId }
}

export function resolveVendorId(
  partyName: string,
  maps: VendorLookupMaps,
): string | undefined {
  const key = norm(partyName)
  if (!key) return undefined
  const aliasId = maps.aliasToVendorId[key]
  if (aliasId) return aliasId
  return maps.vendorsByName.get(key)?.id
}

export function bumpUnresolvedAgency(
  map: Map<string, UnresolvedAgencyAlias>,
  alias: string,
  excelRow: number,
): void {
  const key = norm(alias)
  if (!key) return
  const cur = map.get(key) ?? { alias: alias.trim(), rowCount: 0, sampleRows: [] }
  cur.rowCount += 1
  if (cur.sampleRows.length < 5) cur.sampleRows.push(excelRow)
  map.set(key, cur)
}

/** Parse stored job mapping — supports vendorAliases and legacy agencyAliases. */
export function parseVendorAliasMap(raw: unknown): AgencyAliasMap {
  if (!raw || typeof raw !== 'object') return {}
  const o = raw as { vendorAliases?: Record<string, string>; agencyAliases?: Record<string, string> }
  const source = o.vendorAliases ?? o.agencyAliases
  if (!source || typeof source !== 'object') return {}
  const out: AgencyAliasMap = {}
  for (const [k, v] of Object.entries(source)) {
    if (typeof v === 'string' && v) out[norm(k)] = v
  }
  return out
}

export async function validateActiveVendor(vendorId: string): Promise<void> {
  const row = await prisma.vendor.findFirst({
    where: { id: vendorId, deletedAt: null, status: 'active' },
    select: { id: true },
  })
  if (!row) throw new Error('Vendor not found or inactive')
}

/**
 * Bills store party on agencyId. When Party is resolved from Vendor master,
 * find or create a matching Agency so the bill FK and party reports keep working.
 */
export async function ensureAgencyForVendor(
  vendorId: string,
): Promise<{ agencyId: string; districtId: string; vendorName: string }> {
  const vendor = await prisma.vendor.findFirst({
    where: { id: vendorId, deletedAt: null, status: 'active' },
    select: { id: true, name: true },
  })
  if (!vendor) throw new Error('Vendor not found or inactive')

  const existing = await prisma.agency.findFirst({
    where: {
      deletedAt: null,
      name: { equals: vendor.name, mode: 'insensitive' },
    },
    select: { id: true, districtId: true },
  })
  if (existing) {
    return { agencyId: existing.id, districtId: existing.districtId, vendorName: vendor.name }
  }

  const district = await prisma.district.findFirst({
    where: { deletedAt: null, status: 'active' },
    orderBy: { name: 'asc' },
    select: { id: true },
  })
  if (!district) {
    throw new Error('No active district available to create party agency for vendor')
  }

  const agency = await prisma.agency.create({
    data: {
      name: vendor.name,
      districtId: district.id,
      status: 'active',
    },
    select: { id: true, districtId: true },
  })
  return { agencyId: agency.id, districtId: agency.districtId, vendorName: vendor.name }
}
