import { Router } from 'express'
import {
  cancelCashEntryImportJob,
  createCashImportEmployee,
  createCashImportInvestor,
  createCashImportSecondarySite,
  createCashImportSite,
  createCashImportVendor,
  listCashImportVendors,
  downloadCashEntryImportErrors,
  downloadCashEntryImportLog,
  getCashEntryImportJob,
  getUnresolvedMasters,
  listCashEntryImportJobRows,
  listCashEntryImportJobs,
  resolveMasters,
  resumeCashEntryImportJob,
  retryCashEntryImportJob,
  uploadCashEntryImport,
} from '../../controllers/cashEntryImport.controller.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { importRateLimiter } from '../../middleware/rateLimit.middleware.js'
import { uploadSingle } from '../../middleware/upload.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createCashMasterBodySchema,
  createCashSecondarySiteBodySchema,
  createCashSiteBodySchema,
  importJobIdParamSchema,
  listImportJobRowsQuerySchema,
  listImportJobsQuerySchema,
  resolveMastersBodySchema,
  retryImportJobBodySchema,
} from '../../validators/cashEntryImport.validator.js'

const router = Router()

router.post(
  '/upload',
  importRateLimiter,
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  uploadSingle,
  uploadCashEntryImport,
)

router.post(
  '/masters/sites',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ body: createCashSiteBodySchema }),
  createCashImportSite,
)

router.post(
  '/masters/secondary-sites',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ body: createCashSecondarySiteBodySchema }),
  createCashImportSecondarySite,
)

router.get(
  '/masters/vendors',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  listCashImportVendors,
)

router.post(
  '/masters/vendors',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ body: createCashMasterBodySchema }),
  createCashImportVendor,
)

router.post(
  '/masters/employees',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ body: createCashMasterBodySchema }),
  createCashImportEmployee,
)

router.post(
  '/masters/investors',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ body: createCashMasterBodySchema }),
  createCashImportInvestor,
)

router.get(
  '/jobs',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ query: listImportJobsQuerySchema }),
  listCashEntryImportJobs,
)

router.get(
  '/jobs/:jobId',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  getCashEntryImportJob,
)

router.get(
  '/jobs/:jobId/rows',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema, query: listImportJobRowsQuerySchema }),
  listCashEntryImportJobRows,
)

router.get(
  '/jobs/:jobId/unresolved-masters',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  getUnresolvedMasters,
)

router.post(
  '/jobs/:jobId/resolve-masters',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ params: importJobIdParamSchema, body: resolveMastersBodySchema }),
  resolveMasters,
)

router.post(
  '/jobs/:jobId/resume',
  importRateLimiter,
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ params: importJobIdParamSchema }),
  resumeCashEntryImportJob,
)

router.get(
  '/jobs/:jobId/errors/download',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  downloadCashEntryImportErrors,
)

router.get(
  '/jobs/:jobId/log/download',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  downloadCashEntryImportLog,
)

router.post(
  '/jobs/:jobId/cancel',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ params: importJobIdParamSchema }),
  cancelCashEntryImportJob,
)

router.post(
  '/jobs/:jobId/retry',
  importRateLimiter,
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ params: importJobIdParamSchema, body: retryImportJobBodySchema }),
  retryCashEntryImportJob,
)

export default router
