import { Router } from 'express'
import {
  createSecondarySite,
  deleteSecondarySite,
  getSecondarySite,
  listSecondarySites,
  patchSecondarySiteStatus,
  updateSecondarySite,
} from '../../controllers/secondarySite.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createSecondarySiteBodySchema,
  listSecondarySitesQuerySchema,
  secondarySiteStatusBodySchema,
  updateSecondarySiteBodySchema,
} from '../../validators/secondarySite.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()
router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.MASTERS_READ),
  validate({ query: listSecondarySitesQuerySchema }),
  listSecondarySites,
)
router.get(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_READ),
  validate({ params: uuidParamSchema }),
  getSecondarySite,
)
router.post(
  '/',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ body: createSecondarySiteBodySchema }),
  createSecondarySite,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: updateSecondarySiteBodySchema }),
  updateSecondarySite,
)
router.patch(
  '/:id/status',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: secondarySiteStatusBodySchema }),
  patchSecondarySiteStatus,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema }),
  deleteSecondarySite,
)

export default router
