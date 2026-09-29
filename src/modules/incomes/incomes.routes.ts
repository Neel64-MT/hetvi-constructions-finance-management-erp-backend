import { Router } from 'express'
import {
  createIncome,
  deleteIncome,
  getIncome,
  listIncomes,
  updateIncome,
} from '../../controllers/income.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createIncomeBodySchema,
  listIncomeQuerySchema,
  updateIncomeBodySchema,
} from '../../validators/income.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()

router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ query: listIncomeQuerySchema }),
  listIncomes,
)
router.get(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ params: uuidParamSchema }),
  getIncome,
)
router.post(
  '/',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: createIncomeBodySchema }),
  createIncome,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema, body: updateIncomeBodySchema }),
  updateIncome,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema }),
  deleteIncome,
)

export default router
