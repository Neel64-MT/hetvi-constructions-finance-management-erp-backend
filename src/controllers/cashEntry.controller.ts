import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { cashEntryService } from '../services/cashEntry.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  BulkDeleteCashEntriesBody,
  CreateCashEntryBody,
  ListCashEntriesQuery,
  UpdateCashEntryBody,
} from '../validators/cashEntry.validator.js'

export const listCashEntries = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListCashEntriesQuery
  const data = await cashEntryService.list(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getCashEntry = asyncHandler(async (req: Request, res: Response) => {
  const data = await cashEntryService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createCashEntry = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateCashEntryBody
  const data = await cashEntryService.create(body, req)
  sendSuccess(res, data, 'Cash entry created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateCashEntry = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateCashEntryBody
  const data = await cashEntryService.update(String(req.params.id), body, req)
  sendSuccess(res, data, 'Cash entry updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteCashEntry = asyncHandler(async (req: Request, res: Response) => {
  await cashEntryService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Cash entry deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const bulkDeleteCashEntries = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as BulkDeleteCashEntriesBody
  const data = await cashEntryService.removeMany(body, req)
  sendSuccess(res, data, 'Cash entries deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
