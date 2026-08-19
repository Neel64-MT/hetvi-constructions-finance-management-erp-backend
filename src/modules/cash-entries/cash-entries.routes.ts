import { Router } from 'express'
import {
  bulkDeleteCashEntries,
  createCashEntry,
  deleteCashEntry,
  getCashEntry,
  listCashEntries,
  updateCashEntry,
} from '../../controllers/cashEntry.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  bulkDeleteCashEntriesBodySchema,
  createCashEntryBodySchema,
  listCashEntriesQuerySchema,
  updateCashEntryBodySchema,
} from '../../validators/cashEntry.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()

router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ query: listCashEntriesQuerySchema }),
  listCashEntries,
)
router.get(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ params: uuidParamSchema }),
  getCashEntry,
)
router.post(
  '/',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: createCashEntryBodySchema }),
  createCashEntry,
)
router.post(
  '/bulk-delete',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: bulkDeleteCashEntriesBodySchema }),
  bulkDeleteCashEntries,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema, body: updateCashEntryBodySchema }),
  updateCashEntry,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema }),
  deleteCashEntry,
)

export default router
