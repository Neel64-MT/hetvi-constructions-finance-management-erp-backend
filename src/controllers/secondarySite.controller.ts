import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { secondarySiteService } from '../services/secondarySite.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateSecondarySiteBody,
  ListSecondarySitesQuery,
  UpdateSecondarySiteBody,
} from '../validators/secondarySite.validator.js'

export const listSecondarySites = asyncHandler(async (req: Request, res: Response) => {
  const data = await secondarySiteService.list(req.query as unknown as ListSecondarySitesQuery)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getSecondarySite = asyncHandler(async (req: Request, res: Response) => {
  const data = await secondarySiteService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createSecondarySite = asyncHandler(async (req: Request, res: Response) => {
  const data = await secondarySiteService.create(req.body as CreateSecondarySiteBody, req)
  sendSuccess(res, data, 'Secondary site created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateSecondarySite = asyncHandler(async (req: Request, res: Response) => {
  const data = await secondarySiteService.update(
    String(req.params.id),
    req.body as UpdateSecondarySiteBody,
    req,
  )
  sendSuccess(res, data, 'Secondary site updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchSecondarySiteStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body as { status: 'active' | 'inactive' }
  const data = await secondarySiteService.setStatus(String(req.params.id), status, req)
  sendSuccess(res, data, 'Secondary site status updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteSecondarySite = asyncHandler(async (req: Request, res: Response) => {
  await secondarySiteService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Secondary site deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
