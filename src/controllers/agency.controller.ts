import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { agencyService } from '../services/agency.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { CreateAgencyBody, ListAgenciesQuery, UpdateAgencyBody } from '../validators/agency.validator.js'

export const listAgencies = asyncHandler(async (req: Request, res: Response) => {
  const data = await agencyService.list(req.query as unknown as ListAgenciesQuery)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getAgency = asyncHandler(async (req: Request, res: Response) => {
  const data = await agencyService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createAgency = asyncHandler(async (req: Request, res: Response) => {
  const data = await agencyService.create(req.body as CreateAgencyBody, req)
  sendSuccess(res, data, 'Agency created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateAgency = asyncHandler(async (req: Request, res: Response) => {
  const data = await agencyService.update(String(req.params.id), req.body as UpdateAgencyBody, req)
  sendSuccess(res, data, 'Agency updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchAgencyStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body as { status: 'active' | 'inactive' }
  const data = await agencyService.setStatus(String(req.params.id), status, req)
  sendSuccess(res, data, 'Agency status updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteAgency = asyncHandler(async (req: Request, res: Response) => {
  await agencyService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Agency deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
