import { Router } from 'express'
import {
  createLoan,
  createLoanRepayment,
  deleteLoan,
  deleteLoanRepayment,
  getLoan,
  listLoanRepayments,
  listLoans,
  updateLoan,
  updateLoanRepayment,
} from '../../controllers/loan.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createLoanBodySchema,
  listLoansQuerySchema,
  updateLoanBodySchema,
} from '../../validators/loan.validator.js'
import {
  createLoanRepaymentBodySchema,
  loanRepaymentParamsSchema,
  updateLoanRepaymentBodySchema,
} from '../../validators/loanRepayment.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()

router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.LOANS_READ),
  validate({ query: listLoansQuerySchema }),
  listLoans,
)
router.post(
  '/',
  requirePermissions(PERMISSIONS.LOANS_WRITE),
  validate({ body: createLoanBodySchema }),
  createLoan,
)
router.get(
  '/:id',
  requirePermissions(PERMISSIONS.LOANS_READ),
  validate({ params: uuidParamSchema }),
  getLoan,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.LOANS_WRITE),
  validate({ params: uuidParamSchema, body: updateLoanBodySchema }),
  updateLoan,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.LOANS_WRITE),
  validate({ params: uuidParamSchema }),
  deleteLoan,
)

router.get(
  '/:id/repayments',
  requirePermissions(PERMISSIONS.LOANS_READ),
  validate({ params: uuidParamSchema }),
  listLoanRepayments,
)
router.post(
  '/:id/repayments',
  requirePermissions(PERMISSIONS.LOANS_WRITE),
  validate({ params: uuidParamSchema, body: createLoanRepaymentBodySchema }),
  createLoanRepayment,
)
router.patch(
  '/:id/repayments/:repaymentId',
  requirePermissions(PERMISSIONS.LOANS_WRITE),
  validate({
    params: loanRepaymentParamsSchema,
    body: updateLoanRepaymentBodySchema,
  }),
  updateLoanRepayment,
)
router.delete(
  '/:id/repayments/:repaymentId',
  requirePermissions(PERMISSIONS.LOANS_WRITE),
  validate({ params: loanRepaymentParamsSchema }),
  deleteLoanRepayment,
)

export default router
