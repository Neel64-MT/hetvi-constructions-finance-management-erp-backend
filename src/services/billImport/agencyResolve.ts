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

/**
 * Loan import / New Loan Company: Agency master first, then Vendor (individual).
 * Returns at most one of agencyId or vendorId — never both.
 */
export function resolveLoanPartyResolution(
  partyName: string,
  maps: VendorLookupMaps,
): PartyMasterResolution {
  const key = norm(partyName)
  if (!key) return {}
  const agency = maps.agenciesByName.get(key)
  if (agency) return { agencyId: agency.id }
  const aliasId = maps.aliasToVendorId[key]
  if (aliasId) return { vendorId: aliasId }
  const vendor = maps.vendorsByName.get(key)
  if (vendor) return { vendorId: vendor.id }
  return {}
}

export function isPartyMasterResolved(partyName: string, maps: VendorLookupMaps): boolean {
  const resolved = resolvePartyResolution(partyName, maps)
  return Boolean(resolved.vendorId || resolved.agencyId)
}

export function isLoanPartyMasterResolved(partyName: string, maps: VendorLookupMaps): boolean {
  const resolved = resolveLoanPartyResolution(partyName, maps)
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
 * Reactivates inactive agencies with the same name instead of inserting a duplicate.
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
    select: { id: true, districtId: true, status: true },
    orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
  })
  if (existing) {
    if (existing.status !== 'active') {
      await prisma.agency.update({
        where: { id: existing.id },
        data: { status: 'active' },
      })
    }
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
 * Reactivates inactive vendors with the same name instead of inserting a duplicate.
 */
export async function ensureVendorForAgency(
  agencyId: string,
): Promise<{ vendorId: string; agencyId: string; districtId: string | null; agencyName: string }> {
  const agency = await prisma.agency.findFirst({
    where: { id: agencyId, deletedAt: null },
    select: { id: true, name: true, districtId: true, status: true },
  })
  if (!agency) throw new Error('Agency not found or inactive')
  if (agency.status !== 'active') {
    await prisma.agency.update({
      where: { id: agency.id },
      data: { status: 'active' },
    })
  }

  const existingVendor = await prisma.vendor.findFirst({
    where: {
      deletedAt: null,
      name: { equals: agency.name, mode: 'insensitive' },
    },
    select: { id: true, status: true },
    orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
  })
  if (existingVendor) {
    if (existingVendor.status !== 'active') {
      await prisma.vendor.update({
        where: { id: existingVendor.id },
        data: { status: 'active' },
      })
    }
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

/**
 * Ensure Agency + Vendor masters exist for an Excel party name (create or reactivate).
 * Used by Create-party UI and loan import when name is known but link IDs are missing/stale.
 */
export async function ensureImportPartyLinksByName(
  partyName: string,
): Promise<{ vendorId: string; agencyId: string; districtId?: string | null }> {
  const trimmed = partyName.trim()
  if (!trimmed) throw new Error('Party Name is required')

  let agency = await prisma.agency.findFirst({
    where: { deletedAt: null, name: { equals: trimmed, mode: 'insensitive' } },
    select: { id: true, name: true, districtId: true, status: true },
    orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
  })
  if (agency && agency.status !== 'active') {
    agency = await prisma.agency.update({
      where: { id: agency.id },
      data: { status: 'active' },
      select: { id: true, name: true, districtId: true, status: true },
    })
  }
  if (!agency) {
    agency = await prisma.agency.create({
      data: { name: trimmed, status: 'active' },
      select: { id: true, name: true, districtId: true, status: true },
    })
  }

  let vendor = await prisma.vendor.findFirst({
    where: { deletedAt: null, name: { equals: agency.name, mode: 'insensitive' } },
    select: { id: true, status: true },
    orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
  })
  if (vendor && vendor.status !== 'active') {
    vendor = await prisma.vendor.update({
      where: { id: vendor.id },
      data: { status: 'active' },
      select: { id: true, status: true },
    })
  }
  if (!vendor) {
    vendor = await prisma.vendor.create({
      data: { name: agency.name, status: 'active' },
      select: { id: true, status: true },
    })
  }

  return {
    vendorId: vendor.id,
    agencyId: agency.id,
    districtId: agency.districtId,
  }
}

/** Resolve vendor/agency ids for bank or bill import rows. */
export async function resolveImportPartyLinks(
  item: { vendorId?: string; agencyId?: string; partyName?: string },
): Promise<{ vendorId: string; agencyId: string; districtId?: string | null }> {
  if (item.vendorId) {
    try {
      const agency = await ensureAgencyForVendor(item.vendorId)
      return {
        vendorId: item.vendorId,
        agencyId: agency.agencyId,
        districtId: agency.districtId,
      }
    } catch (err) {
      if (!item.partyName?.trim()) throw err
    }
  }
  if (item.agencyId) {
    try {
      const vendor = await ensureVendorForAgency(item.agencyId)
      return {
        vendorId: vendor.vendorId,
        agencyId: vendor.agencyId,
        districtId: vendor.districtId,
      }
    } catch (err) {
      if (!item.partyName?.trim()) throw err
    }
  }
  if (item.partyName?.trim()) {
    return ensureImportPartyLinksByName(item.partyName)
  }
  throw new Error('Party not resolved')
}
