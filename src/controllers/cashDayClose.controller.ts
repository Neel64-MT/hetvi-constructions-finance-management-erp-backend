import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { cashDayCloseService } from '../services/cashDayClose.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'

export const listCashDailyBalances = asyncHandler(async (req: Request, res: Response) => {
  const page = Number(req.query.page) || 1
  const limit = Number(req.query.limit) || 20
  const data = await cashDayCloseService.listHistory(page, limit)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getCashDailyBalance = asyncHandler(async (req: Request, res: Response) => {
  const data = await cashDayCloseService.getByDate(String(req.params.date))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const closeCashDay = asyncHandler(async (req: Request, res: Response) => {
  const { date } = req.body as { date?: string }
  const data = date
    ? await cashDayCloseService.closeDay(date, req)
    : await cashDayCloseService.closeToday('Asia/Kolkata', req)
  sendSuccess(
    res,
    data,
    data.alreadyClosed ? 'Day already closed' : 'Cash day closed',
    HTTP_STATUS.OK,
    String(getRequestId(req)),
  )
})
