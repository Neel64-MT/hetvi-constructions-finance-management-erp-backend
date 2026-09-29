import { Router } from 'express'
import { createExport, listExportResourceKeys } from '../../controllers/export.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { exportRateLimiter } from '../../middleware/rateLimit.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { exportBodySchema } from '../../validators/commonFeatures.validator.js'

const router = Router()
router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.EXPORT_EXECUTE), listExportResourceKeys)
router.post(
  '/',
  exportRateLimiter,
  requirePermissions(PERMISSIONS.EXPORT_EXECUTE),
  validate({ body: exportBodySchema }),
  createExport,
)

export default router
