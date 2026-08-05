import { Router } from 'express'
import { listActivityLogs } from '../../controllers/auditActivity.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { listActivityLogsQuerySchema } from '../../validators/commonFeatures.validator.js'

const router = Router()
router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.ACTIVITY_READ),
  validate({ query: listActivityLogsQuerySchema }),
  listActivityLogs,
)

export default router
