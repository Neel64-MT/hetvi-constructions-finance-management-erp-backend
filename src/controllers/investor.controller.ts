import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { investorService } from '../services/investor.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateInvestorBody,
  ListInvestorsQuery,
  UpdateInvestorBody,
} from '../validators/investor.validator.js'

export const listInvestors = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListInvestorsQuery
  const data = await investorService.list(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getInvestor = asyncHandler(async (req: Request, res: Response) => {
  const data = await investorService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createInvestor = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateInvestorBody
  const data = await investorService.create(body, req)
  sendSuccess(res, data, 'Investor created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateInvestor = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateInvestorBody
  const data = await investorService.update(String(req.params.id), body, req)
  sendSuccess(res, data, 'Investor updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteInvestor = asyncHandler(async (req: Request, res: Response) => {
  await investorService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Investor deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
