import { Router } from 'express'
import { getMasterLookups } from '../../controllers/lookups.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'

const router = Router()
router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.MASTERS_READ),
  getMasterLookups,
)

export default router
