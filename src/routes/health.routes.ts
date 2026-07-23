import { Router } from 'express'
import { diagnostics, healthCheck } from '../controllers/health.controller.js'
import { authenticate } from '../middleware/authenticate.middleware.js'
import { requirePermissions } from '../middleware/authorize.middleware.js'
import { PERMISSIONS } from '../constants/permissions.js'

const router = Router()

router.get('/', healthCheck)
router.get(
  '/diagnostics',
  authenticate,
  requirePermissions(PERMISSIONS.DIAGNOSTICS_READ),
  diagnostics,
)

export default router
