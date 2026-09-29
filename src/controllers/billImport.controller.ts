import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { billImportService } from '../services/billImport/billImport.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateBillImportAgencyBody,
  ListImportJobRowsQuery,
  ListImportJobsQuery,
  ResolveBillAgenciesBody,
  RetryImportJobBody,
} from '../validators/billImport.validator.js'

export const uploadBillImport = asyncHandler(async (req: Request, res: Response) => {
  const data = await billImportService.upload(req)
  sendSuccess(res, data, 'Bill import queued', HTTP_STATUS.ACCEPTED, String(getRequestId(req)))
})

export const listBillImportJobs = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListImportJobsQuery
  const data = await billImportService.listJobs(String(req.user!.id), query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getBillImportJob = asyncHandler(async (req: Request, res: Response) => {
  const data = await billImportService.getJob(String(req.params.jobId), String(req.user!.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const listBillImportJobRows = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListImportJobRowsQuery
  const data = await billImportService.listRows(
    String(req.params.jobId),
    String(req.user!.id),
    query,
  )
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getBillImportUnresolvedMasters = asyncHandler(async (req: Request, res: Response) => {
  const data = await billImportService.getUnresolvedMasters(
    String(req.params.jobId),
    String(req.user!.id),
  )
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const resolveBillImportMasters = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as ResolveBillAgenciesBody
  const data = await billImportService.resolveMasters(
    String(req.params.jobId),
    String(req.user!.id),
    body,
    req,
  )
  sendSuccess(res, data, 'Party mappings saved', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const resumeBillImportJob = asyncHandler(async (req: Request, res: Response) => {
  const data = await billImportService.resume(String(req.params.jobId), String(req.user!.id), req)
  sendSuccess(res, data, 'Import resumed', HTTP_STATUS.ACCEPTED, String(getRequestId(req)))
})

export const createBillImportAgency = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateBillImportAgencyBody
  const data = await billImportService.createAgencyMaster(body)
  sendSuccess(res, data, 'Vendor created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const listBillImportVendors = asyncHandler(async (req: Request, res: Response) => {
  const data = await billImportService.listVendorsForMapping()
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const listBillImportSites = asyncHandler(async (req: Request, res: Response) => {
  const data = await billImportService.listSitesForMapping()
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createBillImportSite = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateBillImportAgencyBody
  const data = await billImportService.createSiteMaster(body)
  sendSuccess(res, data, 'Site created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const cancelBillImportJob = asyncHandler(async (req: Request, res: Response) => {
  const data = await billImportService.cancel(String(req.params.jobId), String(req.user!.id), req)
  sendSuccess(res, data, 'Import cancelled', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const retryBillImportJob = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as RetryImportJobBody
  const data = await billImportService.retry(
    String(req.params.jobId),
    String(req.user!.id),
    body,
    req,
  )
  sendSuccess(res, data, 'Import retry queued', HTTP_STATUS.ACCEPTED, String(getRequestId(req)))
})

export const downloadBillImportLog = asyncHandler(async (req: Request, res: Response) => {
  const { buffer, filename, contentType } = await billImportService.downloadLog(
    String(req.params.jobId),
    String(req.user!.id),
  )
  res.setHeader('Content-Type', contentType)
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.send(buffer)
})
