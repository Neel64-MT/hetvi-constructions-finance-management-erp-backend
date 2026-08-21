import type { Request, Response } from 'express'
import { z } from 'zod'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { prisma } from '../database/prisma.client.js'
import { logActivity } from '../services/common/activity/activityLog.service.js'
import {
  IMPORT_MIME_TYPES,
  fileUploadService,
} from '../services/common/fileUpload.service.js'
import {
  agencyImportDuplicateKey,
  agencyImportSchema,
  districtImportSchema,
  getImportResource,
  listImportResources,
  normalizeAgencyRawRow,
  normalizeSecondarySiteRawRow,
  normalizeSiteRawRow,
  normalizeVendorRawRow,
  registerImportResource,
  secondarySiteImportDuplicateKey,
  secondarySiteImportSchema,
  siteImportDuplicateKey,
  siteImportSchema,
  vendorImportDuplicateKey,
  vendorImportSchema,
  type AgencyImportRow,
  type DistrictImportRow,
  type SecondarySiteImportRow,
  type SiteImportRow,
  type VendorImportRow,
} from '../services/common/import/importRegistry.js'
import {
  importService,
  parseSpreadsheetBuffer,
} from '../services/common/import/import.service.js'
import {
  findExistingAgencyImportKeys,
  findExistingVendorImportKeys,
} from '../services/common/import/partyMasterImport.js'
import { scanUploadedBuffer } from '../services/common/virusScan.js'
import { logCommonAudit } from '../shared/audit/auditCommon.js'
import { NotFoundError, ValidationAppError } from '../shared/exceptions/AppError.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import { invalidateLookupsCache } from '../services/common/cache/index.js'

let importersRegistered = false

function ensureImporters(): void {
  if (importersRegistered) return
  registerImportResource({
    resource: 'districts',
    schema: districtImportSchema as z.ZodType<DistrictImportRow>,
    duplicateKey: (row: DistrictImportRow) => row.name.trim().toLowerCase(),
    findExistingKeys: async (keys: string[]) => {
      const keySet = new Set(keys.map((k) => k.trim().toLowerCase()))
      const rows = await prisma.district.findMany({
        where: { deletedAt: null },
        select: { name: true },
      })
      return new Set(
        rows.map((r) => r.name.trim().toLowerCase()).filter((n) => keySet.has(n)),
      )
    },
    insertMany: async (rows: DistrictImportRow[], tx) => {
      const created = await Promise.all(
        rows.map((row) =>
          tx.district.create({
            data: { name: row.name.trim(), status: row.status },
            select: { id: true },
          }),
        ),
      )
      return created.map((c) => c.id)
    },
  })

  registerImportResource({
    resource: 'agencies',
    schema: agencyImportSchema as z.ZodType<AgencyImportRow>,
    normalizeRawRow: normalizeAgencyRawRow,
    shouldSkipNormalized: (normalized) => !normalized.party?.trim(),
    duplicateKey: agencyImportDuplicateKey,
    existingPolicy: 'skip',
    findExistingKeys: findExistingAgencyImportKeys,
    prepareRows: async (rows, rowNumbers) => {
      const districts = await prisma.district.findMany({
        where: { deletedAt: null, status: 'active' },
        select: { id: true, name: true },
      })
      const districtByName = new Map(
        districts.map((d) => [d.name.trim().toLowerCase(), d.id]),
      )
      const prepared: AgencyImportRow[] = []
      const errors: { row: number; field?: string; message: string }[] = []
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]
        const districtName = (row.district ?? '').trim()
        if (!districtName) {
          prepared.push({ ...row, district: '', districtId: null })
          continue
        }
        const districtId = districtByName.get(districtName.toLowerCase())
        if (!districtId) {
          errors.push({
            row: rowNumbers[i],
            field: 'district',
            message: `Unknown or inactive district: ${row.district}`,
          })
          continue
        }
        prepared.push({ ...row, districtId })
      }
      return { rows: prepared, errors }
    },
    insertMany: async (rows: AgencyImportRow[], tx) => {
      const created = await Promise.all(
        rows.map((row) =>
          tx.agency.create({
            data: {
              name: row.party.trim(),
              status: 'active',
              ...(row.districtId ? { district: { connect: { id: row.districtId } } } : {}),
            },
            select: { id: true },
          }),
        ),
      )
      return created.map((c) => c.id)
    },
  })

  registerImportResource({
    resource: 'vendors',
    schema: vendorImportSchema as z.ZodType<VendorImportRow>,
    normalizeRawRow: normalizeVendorRawRow,
    shouldSkipNormalized: (normalized) => !normalized.party?.trim(),
    duplicateKey: vendorImportDuplicateKey,
    existingPolicy: 'skip',
    findExistingKeys: findExistingVendorImportKeys,
    insertMany: async (rows: VendorImportRow[], tx) => {
      const created = await Promise.all(
        rows.map((row) =>
          tx.vendor.create({
            data: {
              name: row.party.trim(),
              status: row.status,
            },
            select: { id: true },
          }),
        ),
      )
      return created.map((c) => c.id)
    },
  })

  registerImportResource({
    resource: 'sites',
    schema: siteImportSchema as z.ZodType<SiteImportRow>,
    normalizeRawRow: normalizeSiteRawRow,
    shouldSkipNormalized: (normalized) => !normalized.site?.trim(),
    duplicateKey: siteImportDuplicateKey,
    existingPolicy: 'skip',
    findExistingKeys: async (keys: string[]) => {
      const keySet = new Set(keys.map((k) => k.trim().toLowerCase()))
      const rows = await prisma.site.findMany({
        where: { deletedAt: null, parentSiteId: null },
        select: { name: true },
      })
      return new Set(
        rows.map((r) => r.name.trim().toLowerCase()).filter((n) => keySet.has(n)),
      )
    },
    insertMany: async (rows: SiteImportRow[], tx) => {
      const created = await Promise.all(
        rows.map((row) =>
          tx.site.create({
            data: {
              name: row.site.trim(),
              status: 'active',
            },
            select: { id: true },
          }),
        ),
      )
      return created.map((c) => c.id)
    },
  })

  registerImportResource({
    resource: 'secondary-sites',
    schema: secondarySiteImportSchema as z.ZodType<SecondarySiteImportRow>,
    normalizeRawRow: normalizeSecondarySiteRawRow,
    shouldSkipNormalized: (normalized) => !normalized.name?.trim(),
    duplicateKey: secondarySiteImportDuplicateKey,
    existingPolicy: 'skip',
    findExistingKeys: async (keys: string[]) => {
      const keySet = new Set(keys.map((k) => k.trim().toLowerCase()))
      const rows = await prisma.secondarySite.findMany({
        where: { deletedAt: null },
        select: {
          name: true,
          site: { select: { name: true } },
        },
      })
      const existing = new Set<string>()
      for (const row of rows) {
        const key = `${(row.site?.name ?? '').trim().toLowerCase()}::${row.name.trim().toLowerCase()}`
        if (keySet.has(key)) existing.add(key)
      }
      return existing
    },
    prepareRows: async (rows, rowNumbers) => {
      const sites = await prisma.site.findMany({
        where: { deletedAt: null, parentSiteId: null, status: 'active' },
        select: { id: true, name: true },
      })
      const siteByName = new Map(sites.map((s) => [s.name.trim().toLowerCase(), s.id]))
      const prepared: SecondarySiteImportRow[] = []
      const errors: { row: number; field?: string; message: string }[] = []
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i]
        const siteName = row.site.trim()
        if (!siteName) {
          errors.push({
            row: rowNumbers[i],
            field: 'site',
            message: 'Main site is required (Site or Site Name)',
          })
          continue
        }
        const siteId = siteByName.get(siteName.toLowerCase())
        if (!siteId) {
          errors.push({
            row: rowNumbers[i],
            field: 'site',
            message: `Unknown or inactive main site: ${row.site}`,
          })
          continue
        }
        prepared.push({ ...row, siteId })
      }
      return { rows: prepared, errors }
    },
    insertMany: async (rows: SecondarySiteImportRow[], tx) => {
      const created = await Promise.all(
        rows.map((row) =>
          tx.secondarySite.create({
            data: {
              name: row.name.trim(),
              status: 'active',
              site: { connect: { id: row.siteId! } },
            },
            select: { id: true },
          }),
        ),
      )
      return created.map((c) => c.id)
    },
  })

  importersRegistered = true
}

export const listImportResourceKeys = asyncHandler(async (req: Request, res: Response) => {
  ensureImporters()
  sendSuccess(res, { resources: listImportResources() }, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const runImport = asyncHandler(async (req: Request, res: Response) => {
  ensureImporters()
  const resource = String(req.params.resource)
  const handler = getImportResource(resource)
  if (!handler) throw new NotFoundError(`Unknown import resource: ${resource}`)
  if (!req.file) {
    throw new ValidationAppError('File is required', [{ field: 'file', message: 'File is required' }])
  }

  try {
    fileUploadService.validateFile(
      {
        originalname: req.file.originalname,
        mimetype: req.file.mimetype,
        size: req.file.size,
        buffer: req.file.buffer,
      },
      IMPORT_MIME_TYPES,
    )
    await scanUploadedBuffer(req.file.buffer, {
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
    })
  } catch (err) {
    await logCommonAudit(req, AuditAction.FILES_UPLOAD_FAILED, 'Import', undefined, {
      resource,
      reason: err instanceof Error ? err.message : 'import_validation_failed',
    })
    throw err
  }

  const dryRun = Boolean((req.query as { dryRun?: boolean }).dryRun)
  const rawRows = await parseSpreadsheetBuffer(req.file.buffer, req.file.mimetype, req.file.originalname)
  const result = await importService.run(handler, rawRows, { dryRun })

  if (!dryRun && result.success > 0) {
    await invalidateLookupsCache()
  }

  await logCommonAudit(req, AuditAction.IMPORT_CREATE, 'Import', undefined, {
    resource,
    dryRun,
    total: result.total,
    success: result.success,
    failed: result.failed,
  })
  await logActivity({
    req,
    category: 'user',
    action: 'import.create',
    module: 'import',
    message: `Imported ${resource}: ${result.success}/${result.total} (dryRun=${dryRun})`,
    metadata: { failed: result.failed, skipped: result.skipped ?? 0 },
  })

  sendSuccess(res, result, dryRun ? 'Import dry-run completed' : 'Import completed', HTTP_STATUS.OK, String(getRequestId(req)))
})
