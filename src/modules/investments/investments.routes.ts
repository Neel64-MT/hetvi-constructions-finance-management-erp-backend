import { Router } from 'express'
import {
  createInvestment,
  createInvestmentTransaction,
  deleteInvestment,
  deleteInvestmentTransaction,
  getInvestment,
  listInvestmentTransactions,
  listInvestments,
  reportByDate,
  reportInvestors,
  reportPending,
  reportProfit,
  reportSummary,
  reportTransactions,
  updateInvestment,
  updateInvestmentTransaction,
} from '../../controllers/investment.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createInvestmentBodySchema,
  listInvestmentsQuerySchema,
  updateInvestmentBodySchema,
} from '../../validators/investment.validator.js'
import {
  createInvestmentTransactionBodySchema,
  investmentTransactionParamsSchema,
  updateInvestmentTransactionBodySchema,
} from '../../validators/investmentTransaction.validator.js'
import {
  investmentReportFilterSchema,
  investmentReportListQuerySchema,
  investmentTransactionReportQuerySchema,
} from '../../validators/investmentReport.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()

router.use(authenticate)

// Reports (before /:id)
router.get(
  '/reports/summary',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ query: investmentReportFilterSchema }),
  reportSummary,
)
router.get(
  '/reports/investors',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ query: investmentReportFilterSchema }),
  reportInvestors,
)
router.get(
  '/reports/profit',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ query: investmentReportFilterSchema }),
  reportProfit,
)
router.get(
  '/reports/pending',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ query: investmentReportListQuerySchema }),
  reportPending,
)
router.get(
  '/reports/transactions',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ query: investmentTransactionReportQuerySchema }),
  reportTransactions,
)
router.get(
  '/reports/by-date',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ query: investmentReportFilterSchema }),
  reportByDate,
)

router.get(
  '/',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ query: listInvestmentsQuerySchema }),
  listInvestments,
)
router.post(
  '/',
  requirePermissions(PERMISSIONS.INVESTMENTS_WRITE),
  validate({ body: createInvestmentBodySchema }),
  createInvestment,
)
router.get(
  '/:id',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ params: uuidParamSchema }),
  getInvestment,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.INVESTMENTS_WRITE),
  validate({ params: uuidParamSchema, body: updateInvestmentBodySchema }),
  updateInvestment,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.INVESTMENTS_WRITE),
  validate({ params: uuidParamSchema }),
  deleteInvestment,
)

router.get(
  '/:id/transactions',
  requirePermissions(PERMISSIONS.INVESTMENTS_READ),
  validate({ params: uuidParamSchema }),
  listInvestmentTransactions,
)
router.post(
  '/:id/transactions',
  requirePermissions(PERMISSIONS.INVESTMENTS_WRITE),
  validate({ params: uuidParamSchema, body: createInvestmentTransactionBodySchema }),
  createInvestmentTransaction,
)
router.patch(
  '/:id/transactions/:transactionId',
  requirePermissions(PERMISSIONS.INVESTMENTS_WRITE),
  validate({
    params: investmentTransactionParamsSchema,
    body: updateInvestmentTransactionBodySchema,
  }),
  updateInvestmentTransaction,
)
router.delete(
  '/:id/transactions/:transactionId',
  requirePermissions(PERMISSIONS.INVESTMENTS_WRITE),
  validate({ params: investmentTransactionParamsSchema }),
  deleteInvestmentTransaction,
)

export default router
