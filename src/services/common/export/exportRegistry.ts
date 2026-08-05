import type { ExportColumn, ExportFormat, ExportInput, ExportResult } from './export.service.js'
import { exportService } from './export.service.js'

export type ExportResourceHandler = {
  resource: string
  permission?: string
  resolve: (filters: Record<string, unknown>) => Promise<{
    columns: ExportColumn[]
    rows: Record<string, unknown>[]
    filename?: string
    title?: string
  }>
}

const handlers = new Map<string, ExportResourceHandler>()

export function registerExportResource(handler: ExportResourceHandler): void {
  handlers.set(handler.resource, handler)
}

export function getExportResource(resource: string): ExportResourceHandler | undefined {
  return handlers.get(resource)
}

export function listExportResources(): string[] {
  return [...handlers.keys()]
}

export async function runRegisteredExport(
  resource: string,
  format: ExportFormat,
  filters: Record<string, unknown> = {},
): Promise<ExportResult> {
  const handler = handlers.get(resource)
  if (!handler) {
    throw new Error(`Unknown export resource: ${resource}`)
  }
  const data = await handler.resolve(filters)
  const input: ExportInput = {
    columns: data.columns,
    rows: data.rows,
    format,
    filename: data.filename ?? resource,
    meta: {
      title: data.title ?? resource,
      generatedAt: new Date().toISOString(),
      filters,
    },
  }
  return exportService.export(input)
}
