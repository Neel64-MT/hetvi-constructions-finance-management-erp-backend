import { Router } from 'express'
import { getDashboardSummary } from '../../controllers/dashboard.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { dashboardSummaryQuerySchema } from '../../validators/dashboard.validator.js'

const router = Router()

// Temporary: any authenticated role. Role/permission matrix TBD later.
router.use(authenticate)

router.get(
  '/summary',
  validate({ query: dashboardSummaryQuerySchema }),
  getDashboardSummary,
)

/** Alias for Step 51 cards naming — same payload as /summary. */
router.get(
  '/cards',
  validate({ query: dashboardSummaryQuerySchema }),
  getDashboardSummary,
)

export default router
