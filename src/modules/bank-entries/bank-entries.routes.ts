import { Router } from 'express'
import {
  bulkDeleteBankEntries,
  createBankEntry,
  deleteBankEntry,
  getBankEntry,
  listBankEntries,
  updateBankEntry,
} from '../../controllers/bankEntry.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  bulkDeleteBankEntriesBodySchema,
  createBankEntryBodySchema,
  listBankEntriesQuerySchema,
  updateBankEntryBodySchema,
} from '../../validators/bankEntry.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()

router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ query: listBankEntriesQuerySchema }),
  listBankEntries,
)
router.get(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ params: uuidParamSchema }),
  getBankEntry,
)
router.post(
  '/',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: createBankEntryBodySchema }),
  createBankEntry,
)
router.post(
  '/bulk-delete',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: bulkDeleteBankEntriesBodySchema }),
  bulkDeleteBankEntries,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema, body: updateBankEntryBodySchema }),
  updateBankEntry,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema }),
  deleteBankEntry,
)

export default router
