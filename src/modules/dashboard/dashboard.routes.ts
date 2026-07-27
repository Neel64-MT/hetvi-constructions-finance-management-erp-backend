import { Router } from 'express'
import {
  getDashboardBalanceSheet,
  getDashboardPnl,
  getDashboardSummary,
} from '../../controllers/dashboard.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  dashboardReportRangeQuerySchema,
  dashboardSummaryQuerySchema,
} from '../../validators/dashboard.validator.js'

const router = Router()

router.use(authenticate)
router.use(requirePermissions(PERMISSIONS.DASHBOARD_READ))

router.get(
  '/summary',
  validate({ query: dashboardSummaryQuerySchema }),
  getDashboardSummary,
)

router.get(
  '/cards',
  validate({ query: dashboardSummaryQuerySchema }),
  getDashboardSummary,
)

router.get(
  '/pnl',
  validate({ query: dashboardReportRangeQuerySchema }),
  getDashboardPnl,
)

router.get(
  '/balance-sheet',
  validate({ query: dashboardReportRangeQuerySchema }),
  getDashboardBalanceSheet,
)

export default router
