import { Router } from 'express'
import {
  createInvestor,
  deleteInvestor,
  getInvestor,
  listInvestors,
  updateInvestor,
} from '../../controllers/investor.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createInvestorBodySchema,
  listInvestorsQuerySchema,
  updateInvestorBodySchema,
} from '../../validators/investor.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()

router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ query: listInvestorsQuerySchema }),
  listInvestors,
)
router.post(
  '/',
  requirePermissions(PERMISSIONS.INVESTMENTS_WRITE),
  validate({ body: createInvestorBodySchema }),
  createInvestor,
)
router.get(
  '/:id',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ params: uuidParamSchema }),
  getInvestor,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.INVESTMENTS_WRITE),
  validate({ params: uuidParamSchema, body: updateInvestorBodySchema }),
  updateInvestor,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.INVESTMENTS_WRITE),
  validate({ params: uuidParamSchema }),
  deleteInvestor,
)

export default router
