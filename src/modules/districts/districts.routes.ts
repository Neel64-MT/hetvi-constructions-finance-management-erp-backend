import { Router } from 'express'
import {
  createDistrict,
  deleteDistrict,
  getDistrict,
  listDistricts,
  patchDistrictStatus,
  updateDistrict,
} from '../../controllers/district.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createDistrictBodySchema,
  districtStatusBodySchema,
  listDistrictsQuerySchema,
  updateDistrictBodySchema,
} from '../../validators/district.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()
router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ query: listDistrictsQuerySchema }), listDistricts)
router.get('/:id', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ params: uuidParamSchema }), getDistrict)
router.post('/', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ body: createDistrictBodySchema }), createDistrict)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: updateDistrictBodySchema }),
  updateDistrict,
)
router.patch(
  '/:id/status',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: districtStatusBodySchema }),
  patchDistrictStatus,
)
router.delete('/:id', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ params: uuidParamSchema }), deleteDistrict)

export default router
