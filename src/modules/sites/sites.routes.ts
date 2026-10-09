import { Router } from 'express'
import {
  createSite,
  deleteSite,
  getSite,
  listSites,
  patchSiteStatus,
  updateSite,
} from '../../controllers/site.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createSiteBodySchema,
  listSitesQuerySchema,
  siteStatusBodySchema,
  updateSiteBodySchema,
} from '../../validators/site.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()
router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ query: listSitesQuerySchema }), listSites)
router.get('/:id', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ params: uuidParamSchema }), getSite)
router.post('/', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ body: createSiteBodySchema }), createSite)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: updateSiteBodySchema }),
  updateSite,
)
router.patch(
  '/:id/status',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: siteStatusBodySchema }),
  patchSiteStatus,
)
router.delete('/:id', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ params: uuidParamSchema }), deleteSite)

export default router
