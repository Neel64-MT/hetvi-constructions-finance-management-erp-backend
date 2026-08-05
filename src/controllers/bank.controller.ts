import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { bankService } from '../services/bank.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateBankBody,
  ListBanksQuery,
  UpdateBankBody,
} from '../validators/bank.validator.js'

export const listBanks = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListBanksQuery
  const data = await bankService.list(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getBank = asyncHandler(async (req: Request, res: Response) => {
  const data = await bankService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createBank = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateBankBody
  const data = await bankService.create(body, req)
  sendSuccess(res, data, 'Bank created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateBank = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateBankBody
  const data = await bankService.update(String(req.params.id), body, req)
  sendSuccess(res, data, 'Bank updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchBankStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body as { status: 'active' | 'inactive' }
  const data = await bankService.setStatus(String(req.params.id), status, req)
  sendSuccess(res, data, 'Bank status updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteBank = asyncHandler(async (req: Request, res: Response) => {
  await bankService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Bank deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
