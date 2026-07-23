import { Router } from 'express'
import { listImportResourceKeys, runImport } from '../../controllers/import.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { importRateLimiter } from '../../middleware/rateLimit.middleware.js'
import { uploadSingle } from '../../middleware/upload.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  importQuerySchema,
  importResourceParamSchema,
} from '../../validators/commonFeatures.validator.js'

const router = Router()
router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.IMPORT_EXECUTE), listImportResourceKeys)
router.post(
  '/:resource',
  importRateLimiter,
  requirePermissions(PERMISSIONS.IMPORT_EXECUTE),
  validate({ params: importResourceParamSchema, query: importQuerySchema }),
  uploadSingle,
  runImport,
)

export default router
