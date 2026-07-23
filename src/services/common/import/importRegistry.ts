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
