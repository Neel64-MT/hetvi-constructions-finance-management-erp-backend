import { Router } from 'express'
import {
  cancelBankEntryImportJob,
  downloadBankEntryImportErrors,
  downloadBankEntryImportLog,
  getBankEntryImportJob,
  getUnresolvedBanks,
  getUnresolvedCategories,
  getUnresolvedVendors,
  listBankEntryImportJobRows,
  listBankEntryImportJobs,
  resolveBanks,
  resolveCategories,
  resolveVendors,
  resumeBankEntryImportJob,
  retryBankEntryImportJob,
  uploadBankEntryImport,
} from '../../controllers/bankEntryImport.controller.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { importRateLimiter } from '../../middleware/rateLimit.middleware.js'
import { uploadSingle } from '../../middleware/upload.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  importJobIdParamSchema,
  listImportJobRowsQuerySchema,
  listImportJobsQuerySchema,
  resolveBanksBodySchema,
  resolveCategoriesBodySchema,
  resolveVendorsBodySchema,
  retryImportJobBodySchema,
} from '../../validators/bankEntryImport.validator.js'

const router = Router()

router.post(
  '/upload',
  importRateLimiter,
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  uploadSingle,
  uploadBankEntryImport,
)

router.get(
  '/jobs',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ query: listImportJobsQuerySchema }),
  listBankEntryImportJobs,
)

router.get(
  '/jobs/:jobId',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  getBankEntryImportJob,
)

router.get(
  '/jobs/:jobId/rows',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema, query: listImportJobRowsQuerySchema }),
  listBankEntryImportJobRows,
)

router.get(
  '/jobs/:jobId/unresolved-banks',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  getUnresolvedBanks,
)

router.post(
  '/jobs/:jobId/resolve-banks',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ params: importJobIdParamSchema, body: resolveBanksBodySchema }),
  resolveBanks,
)

router.get(
  '/jobs/:jobId/unresolved-vendors',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  getUnresolvedVendors,
)

router.post(
  '/jobs/:jobId/resolve-vendors',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ params: importJobIdParamSchema, body: resolveVendorsBodySchema }),
  resolveVendors,
)

router.get(
  '/jobs/:jobId/unresolved-categories',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  getUnresolvedCategories,
)

router.post(
  '/jobs/:jobId/resolve-categories',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ params: importJobIdParamSchema, body: resolveCategoriesBodySchema }),
  resolveCategories,
)

router.post(
  '/jobs/:jobId/resume',
  importRateLimiter,
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ params: importJobIdParamSchema }),
  resumeBankEntryImportJob,
)

router.get(
  '/jobs/:jobId/errors/download',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  downloadBankEntryImportErrors,
)

router.get(
  '/jobs/:jobId/log/download',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importJobIdParamSchema }),
  downloadBankEntryImportLog,
)

router.post(
  '/jobs/:jobId/cancel',
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ params: importJobIdParamSchema }),
  cancelBankEntryImportJob,
)

router.post(
  '/jobs/:jobId/retry',
  importRateLimiter,
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE, PERMISSIONS.FINANCE_WRITE),
  validate({ params: importJobIdParamSchema, body: retryImportJobBodySchema }),
  retryBankEntryImportJob,
)

export default router
