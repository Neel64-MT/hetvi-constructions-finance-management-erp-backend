import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { billService } from '../services/bill.service.js'
import { billSettlementService } from '../services/billSettlement.service.js'
import { billReportService } from '../services/billReport.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  BulkDeleteBillsBody,
  CreateBillBody,
  ListBillsQuery,
  UpdateBillBody,
} from '../validators/bill.validator.js'
import type {
  CreateSettlementBody,
  UpdateSettlementBody,
} from '../validators/billSettlement.validator.js'
import type {
  BillReportFilter,
  BillReportListQuery,
} from '../validators/billReport.validator.js'

export const listBills = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListBillsQuery
  const data = await billService.list(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getBill = asyncHandler(async (req: Request, res: Response) => {
  const data = await billService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createBill = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateBillBody
  const data = await billService.create(body, req)
  sendSuccess(res, data, 'Bill created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateBill = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateBillBody
  const data = await billService.update(String(req.params.id), body, req)
  sendSuccess(res, data, 'Bill updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteBill = asyncHandler(async (req: Request, res: Response) => {
  await billService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Bill deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const bulkDeleteBills = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as BulkDeleteBillsBody
  const data = await billService.removeMany(body, req)
  sendSuccess(res, data, 'Bills deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const listSettlements = asyncHandler(async (req: Request, res: Response) => {
  const data = await billSettlementService.list(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createSettlement = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateSettlementBody
  const data = await billSettlementService.create(String(req.params.id), body, req)
  sendSuccess(res, data, 'Settlement created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateSettlement = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateSettlementBody
  const data = await billSettlementService.update(
    String(req.params.id),
    String(req.params.settlementId),
    body,
    req,
  )
  sendSuccess(res, data, 'Settlement updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteSettlement = asyncHandler(async (req: Request, res: Response) => {
  const data = await billSettlementService.remove(
    String(req.params.id),
    String(req.params.settlementId),
    req,
  )
  sendSuccess(res, data, 'Settlement deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportSummary = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as BillReportFilter
  const data = await billReportService.summary(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportPending = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as BillReportListQuery
  const data = await billReportService.pending(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportPaid = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as BillReportListQuery
  const data = await billReportService.paid(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportByAgency = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as BillReportFilter
  const data = await billReportService.byAgency(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportByDate = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as BillReportFilter
  const data = await billReportService.byDate(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const reportByStatus = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as BillReportFilter
  const data = await billReportService.byStatus(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})
