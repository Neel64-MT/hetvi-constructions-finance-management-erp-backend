import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { siteService } from '../services/site.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { CreateSiteBody, ListSitesQuery, UpdateSiteBody } from '../validators/site.validator.js'

export const listSites = asyncHandler(async (req: Request, res: Response) => {
  const data = await siteService.list(req.query as unknown as ListSitesQuery)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getSite = asyncHandler(async (req: Request, res: Response) => {
  const data = await siteService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createSite = asyncHandler(async (req: Request, res: Response) => {
  const data = await siteService.create(req.body as CreateSiteBody, req)
  sendSuccess(res, data, 'Site created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateSite = asyncHandler(async (req: Request, res: Response) => {
  const data = await siteService.update(String(req.params.id), req.body as UpdateSiteBody, req)
  sendSuccess(res, data, 'Site updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchSiteStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body as { status: 'active' | 'inactive' }
  const data = await siteService.setStatus(String(req.params.id), status, req)
  sendSuccess(res, data, 'Site status updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteSite = asyncHandler(async (req: Request, res: Response) => {
  await siteService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Site deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
