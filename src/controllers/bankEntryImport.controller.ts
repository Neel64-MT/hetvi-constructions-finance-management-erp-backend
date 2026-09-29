import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { bankEntryImportService } from '../services/bankEntryImport/bankEntryImport.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  ListImportJobRowsQuery,
  ListImportJobsQuery,
  ResolveBanksBody,
  ResolveCategoriesBody,
  ResolveVendorsBody,
  RetryImportJobBody,
} from '../validators/bankEntryImport.validator.js'

export const uploadBankEntryImport = asyncHandler(async (req: Request, res: Response) => {
  const data = await bankEntryImportService.upload(req)
  sendSuccess(
    res,
    data,
    'Bank entry import queued',
    HTTP_STATUS.ACCEPTED,
    String(getRequestId(req)),
  )
})

export const listBankEntryImportJobs = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListImportJobsQuery
  const data = await bankEntryImportService.listJobs(String(req.user!.id), query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getBankEntryImportJob = asyncHandler(async (req: Request, res: Response) => {
  const data = await bankEntryImportService.getJob(String(req.params.jobId), String(req.user!.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const listBankEntryImportJobRows = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListImportJobRowsQuery
  const data = await bankEntryImportService.listRows(
    String(req.params.jobId),
    String(req.user!.id),
    query,
  )
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getUnresolvedBanks = asyncHandler(async (req: Request, res: Response) => {
  const data = await bankEntryImportService.getUnresolvedBanks(
    String(req.params.jobId),
    String(req.user!.id),
  )
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const resolveBanks = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as ResolveBanksBody
  const data = await bankEntryImportService.resolveBanks(
    String(req.params.jobId),
    String(req.user!.id),
    body,
    req,
  )
  sendSuccess(res, data, 'Bank mappings saved', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getUnresolvedVendors = asyncHandler(async (req: Request, res: Response) => {
  const data = await bankEntryImportService.getUnresolvedVendors(
    String(req.params.jobId),
    String(req.user!.id),
  )
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const resolveVendors = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as ResolveVendorsBody
  const data = await bankEntryImportService.resolveVendors(
    String(req.params.jobId),
    String(req.user!.id),
    body,
    req,
  )
  sendSuccess(res, data, 'Vendor mappings saved', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getUnresolvedCategories = asyncHandler(async (req: Request, res: Response) => {
  const data = await bankEntryImportService.getUnresolvedCategories(
    String(req.params.jobId),
    String(req.user!.id),
  )
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const resolveCategories = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as ResolveCategoriesBody
  const data = await bankEntryImportService.resolveCategories(
    String(req.params.jobId),
    String(req.user!.id),
    body,
    req,
  )
  sendSuccess(res, data, 'Category mappings saved', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const resumeBankEntryImportJob = asyncHandler(async (req: Request, res: Response) => {
  const data = await bankEntryImportService.resume(
    String(req.params.jobId),
    String(req.user!.id),
    req,
  )
  sendSuccess(res, data, 'Import resumed', HTTP_STATUS.ACCEPTED, String(getRequestId(req)))
})

export const cancelBankEntryImportJob = asyncHandler(async (req: Request, res: Response) => {
  const data = await bankEntryImportService.cancel(
    String(req.params.jobId),
    String(req.user!.id),
    req,
  )
  sendSuccess(res, data, 'Import cancelled', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const retryBankEntryImportJob = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as RetryImportJobBody
  const data = await bankEntryImportService.retry(
    String(req.params.jobId),
    String(req.user!.id),
    body,
    req,
  )
  sendSuccess(res, data, 'Import retry queued', HTTP_STATUS.ACCEPTED, String(getRequestId(req)))
})

export const downloadBankEntryImportErrors = asyncHandler(async (req: Request, res: Response) => {
  const result = await bankEntryImportService.downloadLog(
    String(req.params.jobId),
    String(req.user!.id),
  )
  res.setHeader('Content-Type', result.contentType)
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`)
  res.setHeader('Content-Length', String(result.buffer.byteLength))
  res.status(HTTP_STATUS.OK).send(result.buffer)
})

export const downloadBankEntryImportLog = downloadBankEntryImportErrors
