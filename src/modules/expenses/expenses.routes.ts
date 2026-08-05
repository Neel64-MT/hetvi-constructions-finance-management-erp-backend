import { Router } from 'express'
import {
  createExpense,
  createExpenseRefund,
  deleteExpense,
  getExpense,
  listExpenseRefunds,
  listExpenses,
  updateExpense,
} from '../../controllers/expense.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createExpenseBodySchema,
  listExpenseQuerySchema,
  updateExpenseBodySchema,
} from '../../validators/expense.validator.js'
import { createRefundBodySchema } from '../../validators/refund.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()

router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ query: listExpenseQuerySchema }),
  listExpenses,
)
router.get(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ params: uuidParamSchema }),
  getExpense,
)
router.post(
  '/',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: createExpenseBodySchema }),
  createExpense,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema, body: updateExpenseBodySchema }),
  updateExpense,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema }),
  deleteExpense,
)
router.post(
  '/:id/refunds',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema, body: createRefundBodySchema }),
  createExpenseRefund,
)
router.get(
  '/:id/refunds',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ params: uuidParamSchema }),
  listExpenseRefunds,
)

export default router
