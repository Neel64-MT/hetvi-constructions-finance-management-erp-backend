import { Router } from 'express'
import {
  createBank,
  deleteBank,
  getBank,
  listBanks,
  patchBankStatus,
  updateBank,
} from '../../controllers/bank.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  bankStatusBodySchema,
  createBankBodySchema,
  listBanksQuerySchema,
  updateBankBodySchema,
} from '../../validators/bank.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()

router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ query: listBanksQuerySchema }), listBanks)
router.get('/:id', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ params: uuidParamSchema }), getBank)
router.post('/', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ body: createBankBodySchema }), createBank)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: updateBankBodySchema }),
  updateBank,
)
router.patch(
  '/:id/status',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: bankStatusBodySchema }),
  patchBankStatus,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema }),
  deleteBank,
)

export default router
