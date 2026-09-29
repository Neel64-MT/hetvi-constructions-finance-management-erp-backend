import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { dashboardService } from '../services/dashboard.service.js'
import { dashboardReportsService } from '../services/dashboard/dashboardReports.service.js'
import type { DashboardReportRangeQuery } from '../validators/dashboard.validator.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'

export const getDashboardSummary = asyncHandler(async (req: Request, res: Response) => {
  const data = await dashboardService.getSummary()
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getDashboardPnl = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as DashboardReportRangeQuery
  const data = await dashboardReportsService.getPnl(
    { fromDate: query.fromDate, toDate: query.toDate },
    query.siteId,
  )
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getDashboardBalanceSheet = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as DashboardReportRangeQuery
  const data = await dashboardReportsService.getBalanceSheet({
    fromDate: query.fromDate,
    toDate: query.toDate,
  })
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})
