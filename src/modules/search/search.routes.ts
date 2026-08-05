import { Router } from 'express'
import { globalSearch, listSearchTypes } from '../../controllers/search.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { globalSearchQuerySchema } from '../../validators/commonFeatures.validator.js'

const router = Router()
router.use(authenticate)

router.get('/types', requirePermissions(PERMISSIONS.SEARCH_READ), listSearchTypes)
router.get(
  '/',
  requirePermissions(PERMISSIONS.SEARCH_READ),
  validate({ query: globalSearchQuerySchema }),
  globalSearch,
)

export default router
