import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { partnerService } from '../services/partner.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { CreatePartnerBody, ListPartnersQuery, UpdatePartnerBody } from '../validators/partner.validator.js'

export const listPartners = asyncHandler(async (req: Request, res: Response) => {
  const data = await partnerService.list(req.query as unknown as ListPartnersQuery)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getPartner = asyncHandler(async (req: Request, res: Response) => {
  const data = await partnerService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createPartner = asyncHandler(async (req: Request, res: Response) => {
  const data = await partnerService.create(req.body as CreatePartnerBody, req)
  sendSuccess(res, data, 'Partner created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updatePartner = asyncHandler(async (req: Request, res: Response) => {
  const data = await partnerService.update(String(req.params.id), req.body as UpdatePartnerBody, req)
  sendSuccess(res, data, 'Partner updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchPartnerStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body as { status: 'active' | 'inactive' }
  const data = await partnerService.setStatus(String(req.params.id), status, req)
  sendSuccess(res, data, 'Partner status updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deletePartner = asyncHandler(async (req: Request, res: Response) => {
  await partnerService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Partner deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
