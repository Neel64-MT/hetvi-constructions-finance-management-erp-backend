import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { districtService } from '../services/district.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { CreateDistrictBody, ListDistrictsQuery, UpdateDistrictBody } from '../validators/district.validator.js'

export const listDistricts = asyncHandler(async (req: Request, res: Response) => {
  const data = await districtService.list(req.query as unknown as ListDistrictsQuery)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getDistrict = asyncHandler(async (req: Request, res: Response) => {
  const data = await districtService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createDistrict = asyncHandler(async (req: Request, res: Response) => {
  const data = await districtService.create(req.body as CreateDistrictBody, req)
  sendSuccess(res, data, 'District created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateDistrict = asyncHandler(async (req: Request, res: Response) => {
  const data = await districtService.update(String(req.params.id), req.body as UpdateDistrictBody, req)
  sendSuccess(res, data, 'District updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchDistrictStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body as { status: 'active' | 'inactive' }
  const data = await districtService.setStatus(String(req.params.id), status, req)
  sendSuccess(res, data, 'District status updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteDistrict = asyncHandler(async (req: Request, res: Response) => {
  await districtService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'District deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
