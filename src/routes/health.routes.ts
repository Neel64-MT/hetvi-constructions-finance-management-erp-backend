import { Router } from 'express'
import {
  diagnostics,
  healthCheck,
  healthLive,
  metricsEndpoint,
} from '../controllers/health.controller.js'
import { authenticate } from '../middleware/authenticate.middleware.js'
import { requirePermissions } from '../middleware/authorize.middleware.js'
import { PERMISSIONS } from '../constants/permissions.js'

const router = Router()

router.get('/live', healthLive)
router.get('/', healthCheck)
router.get(
  '/metrics',
  authenticate,
  requirePermissions(PERMISSIONS.DIAGNOSTICS_READ),
  metricsEndpoint,
)
router.get(
  '/diagnostics',
  authenticate,
  requirePermissions(PERMISSIONS.DIAGNOSTICS_READ),
  diagnostics,
)

export default router
