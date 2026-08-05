import { Router } from 'express'
import {
  createAgency,
  deleteAgency,
  getAgency,
  listAgencies,
  patchAgencyStatus,
  updateAgency,
} from '../../controllers/agency.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  agencyStatusBodySchema,
  createAgencyBodySchema,
  listAgenciesQuerySchema,
  updateAgencyBodySchema,
} from '../../validators/agency.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()
router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ query: listAgenciesQuerySchema }), listAgencies)
router.get('/:id', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ params: uuidParamSchema }), getAgency)
router.post('/', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ body: createAgencyBodySchema }), createAgency)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: updateAgencyBodySchema }),
  updateAgency,
)
router.patch(
  '/:id/status',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: agencyStatusBodySchema }),
  patchAgencyStatus,
)
router.delete('/:id', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ params: uuidParamSchema }), deleteAgency)

export default router
