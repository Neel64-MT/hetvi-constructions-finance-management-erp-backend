import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { lookupsService } from '../services/lookups.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'

export const getMasterLookups = asyncHandler(async (req: Request, res: Response) => {
  const data = await lookupsService.getMasterLookups()
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})
