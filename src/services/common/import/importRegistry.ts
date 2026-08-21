import { z } from 'zod'
import type { ImportResourceHandler } from './import.service.js'

const handlers = new Map<string, ImportResourceHandler>()

export function registerImportResource<T>(handler: ImportResourceHandler<T>): void {
  handlers.set(handler.resource, handler as ImportResourceHandler)
}

export function getImportResource(resource: string): ImportResourceHandler | undefined {
  return handlers.get(resource)
}

export function listImportResources(): string[] {
  return [...handlers.keys()]
}

/** Reference dry-run-capable importer for districts (name + status). */
export const districtImportSchema = z.object({
  name: z.string().trim().min(1).max(255),
  status: z.enum(['active', 'inactive']).default('active'),
})

export type DistrictImportRow = z.infer<typeof districtImportSchema>

/** Agency import: Party (+ aliases) and optional District. Status is always active. */
export const agencyImportSchema = z.object({
  party: z.string().trim().min(1).max(255),
  district: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => (v == null ? '' : String(v).trim()))
    .pipe(z.string().max(255)),
})

export type AgencyImportRow = z.infer<typeof agencyImportSchema> & { districtId?: string | null }

function normalizeHeaderKey(key: string): string {
  return key.replace(/\u00a0/g, ' ').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function normalizeAgencyRawRow(raw: Record<string, string>): Record<string, string> {
  // Excel headers are free-form; normalize by matching lowercase header keys.
  const lowerByHeader: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!k) continue
    lowerByHeader[normalizeHeaderKey(k)] = v
  }

  const party =
    lowerByHeader['party'] ??
    lowerByHeader['party name'] ??
    lowerByHeader['agency'] ??
    lowerByHeader['agency name'] ??
    lowerByHeader['name'] ??
    ''
  const district =
    lowerByHeader['district'] ??
    lowerByHeader['district name'] ??
    ''

  return {
    party: String(party ?? '').trim(),
    district: String(district ?? '').trim(),
  }
}

export function agencyImportDuplicateKey(row: AgencyImportRow): string {
  return `${row.district.trim().toLowerCase()}::${row.party.trim().toLowerCase()}`
}

/** Vendor import: Party / Vendor name (+ optional status). */
export const vendorImportSchema = z.object({
  party: z.string().trim().min(1).max(255),
  status: z.enum(['active', 'inactive']).default('active'),
})

export type VendorImportRow = z.infer<typeof vendorImportSchema>

export function normalizeVendorRawRow(raw: Record<string, string>): Record<string, string> {
  const lowerByHeader: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!k) continue
    lowerByHeader[k.trim().toLowerCase()] = v
  }

  const party =
    lowerByHeader['party'] ??
    lowerByHeader['party name'] ??
    lowerByHeader['vendor'] ??
    lowerByHeader['vendor name'] ??
    lowerByHeader['vendor / contractor name'] ??
    lowerByHeader['contractor'] ??
    lowerByHeader['contractor name'] ??
    lowerByHeader['agency'] ??
    lowerByHeader['agency name'] ??
    lowerByHeader['name'] ??
    ''
  const status = lowerByHeader['status'] ?? 'active'

  return { party: String(party).trim(), status: String(status).trim() || 'active' }
}

export function vendorImportDuplicateKey(row: VendorImportRow): string {
  return row.party.trim().toLowerCase()
}

/** Site import: Site / Site Name. Status is always active (main sites only). */
export const siteImportSchema = z.object({
  site: z.string().trim().min(1).max(255),
})

export type SiteImportRow = z.infer<typeof siteImportSchema>

export function normalizeSiteRawRow(raw: Record<string, string>): Record<string, string> {
  const lowerByHeader: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!k) continue
    lowerByHeader[normalizeHeaderKey(k)] = v
  }

  const site =
    lowerByHeader['site'] ??
    lowerByHeader['site name'] ??
    lowerByHeader['name'] ??
    ''

  return {
    site: String(site ?? '').trim(),
  }
}

export function siteImportDuplicateKey(row: SiteImportRow): string {
  return row.site.trim().toLowerCase()
}

/** Secondary site import: Secondary Site Name + main Site / Site Name. Status always active. */
export const secondarySiteImportSchema = z.object({
  name: z.string().trim().min(1).max(255),
  site: z.string().trim().min(1).max(255),
})

export type SecondarySiteImportRow = z.infer<typeof secondarySiteImportSchema> & {
  siteId?: string
}

export function normalizeSecondarySiteRawRow(raw: Record<string, string>): Record<string, string> {
  const lowerByHeader: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (!k) continue
    lowerByHeader[normalizeHeaderKey(k)] = v
  }

  const name =
    lowerByHeader['secondary site name'] ??
    lowerByHeader['secondary site'] ??
    lowerByHeader['reference site name'] ??
    lowerByHeader['name'] ??
    ''
  const site =
    lowerByHeader['site'] ??
    lowerByHeader['site name'] ??
    lowerByHeader['main site'] ??
    lowerByHeader['main site name'] ??
    ''

  return {
    name: String(name ?? '').trim(),
    site: String(site ?? '').trim(),
  }
}

export function secondarySiteImportDuplicateKey(row: SecondarySiteImportRow): string {
  return `${row.site.trim().toLowerCase()}::${row.name.trim().toLowerCase()}`
}
