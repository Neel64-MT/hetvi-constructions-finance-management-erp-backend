import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { dashboardService } from '../services/dashboard.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'

export const getDashboardSummary = asyncHandler(async (req: Request, res: Response) => {
  const data = await dashboardService.getSummary()
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})
