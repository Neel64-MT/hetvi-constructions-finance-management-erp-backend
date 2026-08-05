import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { transferService } from '../services/transfer.service.js'
import { openingBalanceService } from '../services/openingBalance.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateBankToBankBody,
  CreateBankToPartnerBody,
  CreatePartnerToCashBody,
  CreateTransferBody,
  UpdateTransferBody,
} from '../validators/transfer.validator.js'

export const transferBankToCash = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateTransferBody
  const data = await transferService.bankToCash(body, req)
  sendSuccess(res, data, 'Transfer completed', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const transferCashToBank = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateTransferBody
  const data = await transferService.cashToBank(body, req)
  sendSuccess(res, data, 'Transfer completed', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const transferBankToBank = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateBankToBankBody
  const data = await transferService.bankToBank(body, req)
  sendSuccess(res, data, 'Bank transfer completed', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const transferBankToPartner = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateBankToPartnerBody
  const data = await transferService.bankToPartner(body, req)
  sendSuccess(res, data, 'Bank to partner transfer completed', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const transferPartnerToCash = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreatePartnerToCashBody
  const data = await transferService.partnerToCash(body, req)
  sendSuccess(res, data, 'Partner to cash transfer completed', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const listOpenBankToPartnerTransfers = asyncHandler(async (req: Request, res: Response) => {
  const partnerId = String(req.query.partnerId)
  const data = await transferService.listOpenBankToPartner(partnerId)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getTransfer = asyncHandler(async (req: Request, res: Response) => {
  const data = await transferService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const updateTransfer = asyncHandler(async (req: Request, res: Response) => {
  const data = await transferService.update(
    String(req.params.id),
    req.body as UpdateTransferBody,
    req,
  )
  sendSuccess(res, data, 'Transfer updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteTransfer = asyncHandler(async (req: Request, res: Response) => {
  await transferService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Transfer deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getOpeningBalances = asyncHandler(async (req: Request, res: Response) => {
  const data = await openingBalanceService.getSummary()
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchBankOpeningBalance = asyncHandler(async (req: Request, res: Response) => {
  const { openingBalance } = req.body as { openingBalance: number }
  const data = await openingBalanceService.patchBankOpeningBalance(
    String(req.params.id),
    openingBalance,
    req,
  )
  sendSuccess(res, data, 'Bank opening balance updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchCashOpeningBalance = asyncHandler(async (req: Request, res: Response) => {
  const { openingCashBalance } = req.body as { openingCashBalance: number }
  const data = await openingBalanceService.patchCashOpeningBalance(openingCashBalance, req)
  sendSuccess(res, data, 'Cash opening balance updated', HTTP_STATUS.OK, String(getRequestId(req)))
})
