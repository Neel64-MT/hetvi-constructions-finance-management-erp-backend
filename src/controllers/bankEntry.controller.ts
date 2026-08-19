import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { bankEntryService } from '../services/bankEntry.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  BulkDeleteBankEntriesBody,
  CreateBankEntryBody,
  ListBankEntriesQuery,
  UpdateBankEntryBody,
} from '../validators/bankEntry.validator.js'

export const listBankEntries = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListBankEntriesQuery
  const data = await bankEntryService.list(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getBankEntry = asyncHandler(async (req: Request, res: Response) => {
  const data = await bankEntryService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createBankEntry = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateBankEntryBody
  const data = await bankEntryService.create(body, req)
  sendSuccess(res, data, 'Bank entry created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateBankEntry = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateBankEntryBody
  const data = await bankEntryService.update(String(req.params.id), body, req)
  sendSuccess(res, data, 'Bank entry updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteBankEntry = asyncHandler(async (req: Request, res: Response) => {
  await bankEntryService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Bank entry deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const bulkDeleteBankEntries = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as BulkDeleteBankEntriesBody
  const data = await bankEntryService.removeMany(body, req)
  sendSuccess(res, data, 'Bank entries deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
