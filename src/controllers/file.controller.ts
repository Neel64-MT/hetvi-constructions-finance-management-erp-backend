import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { fileUploadService } from '../services/common/fileUpload.service.js'
import { ValidationAppError } from '../shared/exceptions/AppError.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'

export const uploadFile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) {
    throw new ValidationAppError('File is required', [{ field: 'file', message: 'File is required' }])
  }
  const module = typeof req.query.module === 'string' ? req.query.module : undefined
  const data = await fileUploadService.upload(
    {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
      buffer: req.file.buffer,
    },
    req,
    module,
  )
  sendSuccess(res, data, 'File uploaded', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const getFileMeta = asyncHandler(async (req: Request, res: Response) => {
  const data = await fileUploadService.getMeta(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

function contentDisposition(filename: string): string {
  const ascii = filename
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/["\\]/g, '_')
    .replace(/[\r\n]/g, '')
  const encoded = encodeURIComponent(filename).replace(/['()]/g, escape)
  return `attachment; filename="${ascii || 'download'}"; filename*=UTF-8''${encoded}`
}

export const downloadFile = asyncHandler(async (req: Request, res: Response) => {
  const { file, stream } = await fileUploadService.getDownload(String(req.params.id))
  res.setHeader('Content-Type', file.mimeType)
  res.setHeader('Content-Disposition', contentDisposition(file.originalName))
  res.setHeader('Content-Length', String(file.sizeBytes))
  stream.pipe(res)
})

export const deleteFile = asyncHandler(async (req: Request, res: Response) => {
  const data = await fileUploadService.remove(String(req.params.id), req)
  sendSuccess(res, data, 'File deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
