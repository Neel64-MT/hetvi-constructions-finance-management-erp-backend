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
  districtImportSchema,
  getImportResource,
  listImportResources,
  registerImportResource,
  type DistrictImportRow,
} from '../services/common/import/importRegistry.js'
import {
  importService,
  parseSpreadsheetBuffer,
} from '../services/common/import/import.service.js'
import { scanUploadedBuffer } from '../services/common/virusScan.js'
import { logCommonAudit } from '../shared/audit/auditCommon.js'
import { NotFoundError, ValidationAppError } from '../shared/exceptions/AppError.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'

let districtImporterRegistered = false

function ensureDistrictImporter(): void {
  if (districtImporterRegistered) return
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
  districtImporterRegistered = true
}

export const listImportResourceKeys = asyncHandler(async (req: Request, res: Response) => {
  ensureDistrictImporter()
  sendSuccess(res, { resources: listImportResources() }, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const runImport = asyncHandler(async (req: Request, res: Response) => {
  ensureDistrictImporter()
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
    metadata: { failed: result.failed },
  })

  sendSuccess(res, result, dryRun ? 'Import dry-run completed' : 'Import completed', HTTP_STATUS.OK, String(getRequestId(req)))
})
