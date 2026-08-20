import { prisma } from '../../../database/prisma.client.js'
import { agencyImportDuplicateKey, type AgencyImportRow } from './importRegistry.js'

/** Normalize party/vendor/agency name for cross-master duplicate checks. */
export function normalizePartyName(name: string): string {
  return name.trim().toLowerCase()
}

export function partyFromAgencyImportKey(key: string): string {
  const sep = key.indexOf('::')
  return sep >= 0 ? key.slice(sep + 2) : key
}

/** Vendor import keys are party names only — match vendors or agencies with the same name. */
export async function findExistingVendorImportKeys(keys: string[]): Promise<Set<string>> {
  const keySet = new Set(keys.map(normalizePartyName))
  if (keySet.size === 0) return new Set()

  const [vendors, agencies] = await Promise.all([
    prisma.vendor.findMany({
      where: { deletedAt: null },
      select: { name: true },
    }),
    prisma.agency.findMany({
      where: { deletedAt: null },
      select: { name: true },
    }),
  ])

  const existing = new Set<string>()
  for (const row of [...vendors, ...agencies]) {
    const k = normalizePartyName(row.name)
    if (keySet.has(k)) existing.add(k)
  }
  return existing
}

/** Agency import keys are district::party — match agencies or any vendor with the same party name. */
export async function findExistingAgencyImportKeys(keys: string[]): Promise<Set<string>> {
  const keySet = new Set(keys)
  if (keySet.size === 0) return new Set()

  const [agencies, vendors] = await Promise.all([
    prisma.agency.findMany({
      where: { deletedAt: null },
      select: { name: true, district: { select: { name: true } } },
    }),
    prisma.vendor.findMany({
      where: { deletedAt: null },
      select: { name: true },
    }),
  ])

  const existing = new Set<string>()

  for (const row of agencies) {
    const k = agencyImportDuplicateKey({
      party: row.name,
      district: row.district?.name ?? '',
      status: 'active',
    } satisfies AgencyImportRow)
    if (keySet.has(k)) existing.add(k)
  }

  const vendorNames = new Set(vendors.map((v) => normalizePartyName(v.name)))
  for (const key of keys) {
    if (vendorNames.has(partyFromAgencyImportKey(key))) existing.add(key)
  }

  return existing
}
