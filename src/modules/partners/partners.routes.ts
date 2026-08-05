import { Router } from 'express'
import {
  createPartner,
  deletePartner,
  getPartner,
  listPartners,
  patchPartnerStatus,
  updatePartner,
} from '../../controllers/partner.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createPartnerBodySchema,
  listPartnersQuerySchema,
  partnerStatusBodySchema,
  updatePartnerBodySchema,
} from '../../validators/partner.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()
router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ query: listPartnersQuerySchema }), listPartners)
router.get('/:id', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ params: uuidParamSchema }), getPartner)
router.post('/', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ body: createPartnerBodySchema }), createPartner)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: updatePartnerBodySchema }),
  updatePartner,
)
router.patch(
  '/:id/status',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: partnerStatusBodySchema }),
  patchPartnerStatus,
)
router.delete('/:id', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ params: uuidParamSchema }), deletePartner)

export default router
