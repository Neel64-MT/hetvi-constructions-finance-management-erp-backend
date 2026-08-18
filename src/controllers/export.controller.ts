import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { exportService } from '../services/common/export/export.service.js'
import {
  getExportResource,
  listExportResources,
  runRegisteredExport,
} from '../services/common/export/exportRegistry.js'
import { logActivity } from '../services/common/activity/activityLog.service.js'
import { logCommonAudit } from '../shared/audit/auditCommon.js'
import { NotFoundError, ValidationAppError, AuthorizationError } from '../shared/exceptions/AppError.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { ExportBody } from '../validators/commonFeatures.validator.js'

export const listExportResourceKeys = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(res, { resources: listExportResources() }, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createExport = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as ExportBody
  let result

  if (body.resource) {
    const handler = getExportResource(body.resource)
    if (!handler) throw new NotFoundError(`Unknown export resource: ${body.resource}`)
    if (handler.permission && !req.user?.permissions.includes(handler.permission)) {
      throw new AuthorizationError('Missing permission for this export resource')
    }
    result = await runRegisteredExport(body.resource, body.format, body.filters ?? {})
  } else {
    if (!body.columns?.length || !body.rows) {
      throw new ValidationAppError('columns and rows are required', [
        { field: 'columns', message: 'Required when resource is omitted' },
      ])
    }
    result = await exportService.export({
      columns: body.columns,
      rows: body.rows,
      format: body.format,
      filename: body.filename,
      meta: {
        title: body.title,
        generatedAt: new Date().toISOString(),
      },
    })
  }

  await logCommonAudit(req, AuditAction.EXPORT_CREATE, 'Export', undefined, {
    format: result.format,
    filename: result.filename,
    rowCount: result.rowCount,
    resource: body.resource,
  })
  await logActivity({
    req,
    category: 'user',
    action: 'export.create',
    module: 'export',
    message: `Exported ${result.rowCount} rows as ${result.format}`,
    metadata: { filename: result.filename, resource: body.resource },
  })

  res.setHeader('Content-Type', result.contentType)
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`)
  res.setHeader('Content-Length', String(result.buffer.byteLength))
  res.status(HTTP_STATUS.OK).send(result.buffer)
})
