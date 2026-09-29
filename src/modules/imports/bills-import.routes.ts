import { Router } from 'express'
import {
  cancelBillImportJob,
  createBillImportAgency,
  createBillImportSite,
  downloadBillImportLog,
  getBillImportJob,
  getBillImportUnresolvedMasters,
  listBillImportJobRows,
  listBillImportJobs,
  listBillImportSites,
  listBillImportVendors,
  resolveBillImportMasters,
  resumeBillImportJob,
  retryBillImportJob,
  uploadBillImport,
} from '../../controllers/billImport.controller.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { importRateLimiter } from '../../middleware/rateLimit.middleware.js'
import { uploadSingle } from '../../middleware/upload.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createBillImportAgencyBodySchema,
  importJobIdParamSchema,
  listImportJobRowsQuerySchema,
  listImportJobsQuerySchema,
  resolveBillAgenciesBodySchema,
  retryImportJobBodySchema,
} from '../../validators/billImport.validator.js'

const router = Router()

router.post(
  '/upload',
  importRateLimiter,
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.BILLS_WRITE),
  uploadSingle,
  uploadBillImport,
)

router.post(
  '/masters/agencies',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.MASTERS_WRITE),
  validate({ body: createBillImportAgencyBodySchema }),
  createBillImportAgency,
)

router.get(
  '/masters/vendors',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  listBillImportVendors,
)

router.post(
  '/masters/vendors',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.MASTERS_WRITE),
  validate({ body: createBillImportAgencyBodySchema }),
  createBillImportAgency,
)

router.get(
  '/masters/sites',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  listBillImportSites,
)

router.post(
  '/masters/sites',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.MASTERS_WRITE),
  validate({ body: createBillImportAgencyBodySchema }),
  createBillImportSite,
)

router.get(
  '/jobs',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ query: listImportJobsQuerySchema }),
  listBillImportJobs,
)

router.get(
  '/jobs/:jobId',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  getBillImportJob,
)

router.get(
  '/jobs/:jobId/rows',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema, query: listImportJobRowsQuerySchema }),
  listBillImportJobRows,
)

router.get(
  '/jobs/:jobId/unresolved-masters',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  getBillImportUnresolvedMasters,
)

router.post(
  '/jobs/:jobId/resolve-masters',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.BILLS_WRITE),
  validate({ params: importJobIdParamSchema, body: resolveBillAgenciesBodySchema }),
  resolveBillImportMasters,
)

router.post(
  '/jobs/:jobId/resume',
  importRateLimiter,
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.BILLS_WRITE),
  validate({ params: importJobIdParamSchema }),
  resumeBillImportJob,
)

router.get(
  '/jobs/:jobId/log/download',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  downloadBillImportLog,
)

router.post(
  '/jobs/:jobId/cancel',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.BILLS_WRITE),
  validate({ params: importJobIdParamSchema }),
  cancelBillImportJob,
)

router.post(
  '/jobs/:jobId/retry',
  importRateLimiter,
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.BILLS_WRITE),
  validate({ params: importJobIdParamSchema, body: retryImportJobBodySchema }),
  retryBillImportJob,
)

export default router
