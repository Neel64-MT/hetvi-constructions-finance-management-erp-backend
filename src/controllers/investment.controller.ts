import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { investmentService } from '../services/investment.service.js'
import { investmentTransactionService } from '../services/investmentTransaction.service.js'
import { investmentReportService } from '../services/investmentReport.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateInvestmentBody,
  ListInvestmentsQuery,
  UpdateInvestmentBody,
} from '../validators/investment.validator.js'
import type {
  CreateInvestmentTransactionBody,
  UpdateInvestmentTransactionBody,
} from '../validators/investmentTransaction.validator.js'
import type {
  InvestmentReportFilter,
  InvestmentReportListQuery,
  InvestmentTransactionReportQuery,
} from '../validators/investmentReport.validator.js'

export const listInvestments = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListInvestmentsQuery
  const data = await investmentService.list(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getInvestment = asyncHandler(async (req: Request, res: Response) => {
  const data = await investmentService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createInvestment = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateInvestmentBody
  const data = await investmentService.create(body, req)
  sendSuccess(res, data, 'Investment created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateInvestment = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateInvestmentBody
  const data = await investmentService.update(String(req.params.id), body, req)
  sendSuccess(res, data, 'Investment updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteInvestment = asyncHandler(async (req: Request, res: Response) => {
  await investmentService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Investment deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const listInvestmentTransactions = asyncHandler(async (req: Request, res: Response) => {
  const data = await investmentTransactionService.list(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createInvestmentTransaction = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateInvestmentTransactionBody
  const data = await investmentTransactionService.create(String(req.params.id), body, req)
  sendSuccess(res, data, 'Transaction created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateInvestmentTransaction = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateInvestmentTransactionBody
  const data = await investmentTransactionService.update(
    String(req.params.id),
    String(req.params.transactionId),
    body,
    req,
  )
  sendSuccess(res, data, 'Transaction updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteInvestmentTransaction = asyncHandler(async (req: Request, res: Response) => {
  const data = await investmentTransactionService.remove(
    String(req.params.id),
    String(req.params.transactionId),
    req,
  )
  sendSuccess(res, data, 'Transaction deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportSummary = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as InvestmentReportFilter
  const data = await investmentReportService.summary(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportInvestors = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as InvestmentReportFilter
  const data = await investmentReportService.byInvestors(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportProfit = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as InvestmentReportFilter
  const data = await investmentReportService.profit(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportPending = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as InvestmentReportListQuery
  const data = await investmentReportService.pending(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportTransactions = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as InvestmentTransactionReportQuery
  const data = await investmentReportService.transactions(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportByDate = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as InvestmentReportFilter
  const data = await investmentReportService.byDate(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})
