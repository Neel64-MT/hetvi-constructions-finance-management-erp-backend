import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { expenseService } from '../services/expense.service.js'
import { refundService } from '../services/refund.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateExpenseBody,
  ListExpenseQuery,
  UpdateExpenseBody,
} from '../validators/expense.validator.js'
import type { CreateRefundBody } from '../validators/refund.validator.js'

export const listExpenses = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListExpenseQuery
  const data = await expenseService.list(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getExpense = asyncHandler(async (req: Request, res: Response) => {
  const data = await expenseService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createExpense = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateExpenseBody
  const data = await expenseService.create(body, req)
  sendSuccess(res, data, 'Expense created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateExpense = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateExpenseBody
  const data = await expenseService.update(String(req.params.id), body, req)
  sendSuccess(res, data, 'Expense updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteExpense = asyncHandler(async (req: Request, res: Response) => {
  await expenseService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Expense deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createExpenseRefund = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateRefundBody
  const data = await refundService.create(String(req.params.id), body, req)
  sendSuccess(res, data, 'Refund recorded', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const listExpenseRefunds = asyncHandler(async (req: Request, res: Response) => {
  const data = await refundService.list(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})
