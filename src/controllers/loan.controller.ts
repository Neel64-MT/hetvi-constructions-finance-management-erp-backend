import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { loanService } from '../services/loan.service.js'
import { loanRepaymentService } from '../services/loanRepayment.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateLoanBody,
  ListLoansQuery,
  UpdateLoanBody,
} from '../validators/loan.validator.js'
import type {
  CreateLoanRepaymentBody,
  UpdateLoanRepaymentBody,
} from '../validators/loanRepayment.validator.js'

export const listLoans = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListLoansQuery
  const data = await loanService.list(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getLoan = asyncHandler(async (req: Request, res: Response) => {
  const data = await loanService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createLoan = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateLoanBody
  const data = await loanService.create(body, req)
  sendSuccess(res, data, 'Loan created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateLoan = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateLoanBody
  const data = await loanService.update(String(req.params.id), body, req)
  sendSuccess(res, data, 'Loan updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteLoan = asyncHandler(async (req: Request, res: Response) => {
  await loanService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Loan deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const listLoanRepayments = asyncHandler(async (req: Request, res: Response) => {
  const data = await loanRepaymentService.list(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createLoanRepayment = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateLoanRepaymentBody
  const data = await loanRepaymentService.create(String(req.params.id), body, req)
  sendSuccess(res, data, 'Repayment created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateLoanRepayment = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateLoanRepaymentBody
  const data = await loanRepaymentService.update(
    String(req.params.id),
    String(req.params.repaymentId),
    body,
    req,
  )
  sendSuccess(res, data, 'Repayment updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteLoanRepayment = asyncHandler(async (req: Request, res: Response) => {
  const data = await loanRepaymentService.remove(
    String(req.params.id),
    String(req.params.repaymentId),
    req,
  )
  sendSuccess(res, data, 'Repayment deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
