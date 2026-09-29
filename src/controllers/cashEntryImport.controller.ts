import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { cashEntryImportService } from '../services/cashEntryImport/cashEntryImport.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateCashMasterBody,
  CreateCashSecondarySiteBody,
  CreateCashSiteBody,
  ListImportJobRowsQuery,
  ListImportJobsQuery,
  ResolveMastersBody,
  RetryImportJobBody,
} from '../validators/cashEntryImport.validator.js'

export const uploadCashEntryImport = asyncHandler(async (req: Request, res: Response) => {
  const data = await cashEntryImportService.upload(req)
  sendSuccess(
    res,
    data,
    'Cash entry import queued',
    HTTP_STATUS.ACCEPTED,
    String(getRequestId(req)),
  )
})

export const listCashEntryImportJobs = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListImportJobsQuery
  const data = await cashEntryImportService.listJobs(String(req.user!.id), query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getCashEntryImportJob = asyncHandler(async (req: Request, res: Response) => {
  const data = await cashEntryImportService.getJob(String(req.params.jobId), String(req.user!.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const listCashEntryImportJobRows = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListImportJobRowsQuery
  const data = await cashEntryImportService.listRows(
    String(req.params.jobId),
    String(req.user!.id),
    query,
  )
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getUnresolvedMasters = asyncHandler(async (req: Request, res: Response) => {
  const data = await cashEntryImportService.getUnresolvedMasters(
    String(req.params.jobId),
    String(req.user!.id),
  )
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const resolveMasters = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as ResolveMastersBody
  const data = await cashEntryImportService.resolveMasters(
    String(req.params.jobId),
    String(req.user!.id),
    body,
    req,
  )
  sendSuccess(res, data, 'Master mappings saved', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const resumeCashEntryImportJob = asyncHandler(async (req: Request, res: Response) => {
  const data = await cashEntryImportService.resume(
    String(req.params.jobId),
    String(req.user!.id),
    req,
  )
  sendSuccess(res, data, 'Import resumed', HTTP_STATUS.ACCEPTED, String(getRequestId(req)))
})

export const createCashImportSite = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateCashSiteBody
  const data = await cashEntryImportService.createSiteMaster(body)
  sendSuccess(res, data, 'Site created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const createCashImportSecondarySite = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateCashSecondarySiteBody
  const data = await cashEntryImportService.createSecondarySiteMaster(body)
  sendSuccess(res, data, 'Secondary site created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const createCashImportVendor = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateCashMasterBody
  const data = await cashEntryImportService.createVendorMaster(body)
  sendSuccess(res, data, 'Vendor created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const listCashImportVendors = asyncHandler(async (req: Request, res: Response) => {
  const data = await cashEntryImportService.listVendorsForMapping()
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createCashImportEmployee = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateCashMasterBody
  const data = await cashEntryImportService.createEmployeeMaster(body)
  sendSuccess(res, data, 'Employee created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const createCashImportInvestor = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateCashMasterBody
  const data = await cashEntryImportService.createInvestorMaster(body)
  sendSuccess(res, data, 'Investor created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const cancelCashEntryImportJob = asyncHandler(async (req: Request, res: Response) => {
  const data = await cashEntryImportService.cancel(
    String(req.params.jobId),
    String(req.user!.id),
    req,
  )
  sendSuccess(res, data, 'Import cancelled', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const retryCashEntryImportJob = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as RetryImportJobBody
  const data = await cashEntryImportService.retry(
    String(req.params.jobId),
    String(req.user!.id),
    body,
    req,
  )
  sendSuccess(res, data, 'Import retry queued', HTTP_STATUS.ACCEPTED, String(getRequestId(req)))
})

export const downloadCashEntryImportErrors = asyncHandler(async (req: Request, res: Response) => {
  const result = await cashEntryImportService.downloadLog(
    String(req.params.jobId),
    String(req.user!.id),
  )
  res.setHeader('Content-Type', result.contentType)
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`)
  res.setHeader('Content-Length', String(result.buffer.byteLength))
  res.status(HTTP_STATUS.OK).send(result.buffer)
})

export const downloadCashEntryImportLog = downloadCashEntryImportErrors
