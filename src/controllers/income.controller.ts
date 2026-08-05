import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { incomeService } from '../services/income.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateIncomeBody,
  ListIncomeQuery,
  UpdateIncomeBody,
} from '../validators/income.validator.js'

export const listIncomes = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListIncomeQuery
  const data = await incomeService.list(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getIncome = asyncHandler(async (req: Request, res: Response) => {
  const data = await incomeService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createIncome = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateIncomeBody
  const data = await incomeService.create(body, req)
  sendSuccess(res, data, 'Income created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateIncome = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateIncomeBody
  const data = await incomeService.update(String(req.params.id), body, req)
  sendSuccess(res, data, 'Income updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteIncome = asyncHandler(async (req: Request, res: Response) => {
  await incomeService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Income deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
