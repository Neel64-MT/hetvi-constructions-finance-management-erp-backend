import { prisma } from '../../database/prisma.client.js'
import type { AgencyAliasMap, UnresolvedAgencyAlias } from './types.js'

/** Vendor / agency lookup for Excel Party names (alias map values are vendor IDs). */
export type VendorLookupMaps = {
  vendorsByName: Map<string, { id: string; name: string }>
  agenciesByName: Map<string, { id: string; name: string }>
  aliasToVendorId: AgencyAliasMap
}

export type PartyMasterResolution = {
  vendorId?: string
  agencyId?: string
}

function norm(s: string): string {
  return s.trim().toLowerCase()
}

export async function loadVendorLookupMaps(aliasMap: AgencyAliasMap = {}): Promise<VendorLookupMaps> {
  const [vendors, agencies, aliases] = await Promise.all([
    prisma.vendor.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, name: true },
    }),
    prisma.agency.findMany({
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

  const agenciesByName = new Map<string, { id: string; name: string }>()
  for (const agency of agencies) {
    const key = norm(agency.name)
    if (key && !agenciesByName.has(key)) {
      agenciesByName.set(key, { id: agency.id, name: agency.name })
    }
  }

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

  return { vendorsByName, agenciesByName, aliasToVendorId }
}

export function resolvePartyResolution(
  partyName: string,
  maps: VendorLookupMaps,
): PartyMasterResolution {
  const key = norm(partyName)
  if (!key) return {}
  const aliasId = maps.aliasToVendorId[key]
  if (aliasId) return { vendorId: aliasId }
  const vendor = maps.vendorsByName.get(key)
  if (vendor) return { vendorId: vendor.id }
  const agency = maps.agenciesByName.get(key)
  if (agency) return { agencyId: agency.id }
  return {}
}

export function isPartyMasterResolved(partyName: string, maps: VendorLookupMaps): boolean {
  const resolved = resolvePartyResolution(partyName, maps)
  return Boolean(resolved.vendorId || resolved.agencyId)
}

export function resolveVendorId(
  partyName: string,
  maps: VendorLookupMaps,
): string | undefined {
  return resolvePartyResolution(partyName, maps).vendorId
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
): Promise<{ agencyId: string; districtId: string | null; vendorName: string }> {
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

  const agency = await prisma.agency.create({
    data: {
      name: vendor.name,
      status: 'active',
    },
    select: { id: true, districtId: true },
  })
  return { agencyId: agency.id, districtId: agency.districtId, vendorName: vendor.name }
}

/**
 * Bank/bill imports store vendorId on entries. When Party matches Agency master only,
 * find or create a matching Vendor with the same name.
 */
export async function ensureVendorForAgency(
  agencyId: string,
): Promise<{ vendorId: string; agencyId: string; districtId: string | null; agencyName: string }> {
  const agency = await prisma.agency.findFirst({
    where: { id: agencyId, deletedAt: null, status: 'active' },
    select: { id: true, name: true, districtId: true },
  })
  if (!agency) throw new Error('Agency not found or inactive')

  const existingVendor = await prisma.vendor.findFirst({
    where: {
      deletedAt: null,
      name: { equals: agency.name, mode: 'insensitive' },
    },
    select: { id: true },
  })
  if (existingVendor) {
    return {
      vendorId: existingVendor.id,
      agencyId: agency.id,
      districtId: agency.districtId,
      agencyName: agency.name,
    }
  }

  const vendor = await prisma.vendor.create({
    data: {
      name: agency.name,
      status: 'active',
    },
    select: { id: true },
  })
  return {
    vendorId: vendor.id,
    agencyId: agency.id,
    districtId: agency.districtId,
    agencyName: agency.name,
  }
}

/** Resolve vendor/agency ids for bank or bill import rows. */
export async function resolveImportPartyLinks(
  item: { vendorId?: string; agencyId?: string },
): Promise<{ vendorId: string; agencyId: string; districtId?: string | null }> {
  if (item.vendorId) {
    const agency = await ensureAgencyForVendor(item.vendorId)
    return {
      vendorId: item.vendorId,
      agencyId: agency.agencyId,
      districtId: agency.districtId,
    }
  }
  if (item.agencyId) {
    const vendor = await ensureVendorForAgency(item.agencyId)
    return {
      vendorId: vendor.vendorId,
      agencyId: vendor.agencyId,
      districtId: vendor.districtId,
    }
  }
  throw new Error('Party not resolved')
}
