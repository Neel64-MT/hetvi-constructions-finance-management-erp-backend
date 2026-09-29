import { Router } from 'express'
import {
  createBill,
  createSettlement,
  bulkDeleteBills,
  deleteBill,
  deleteSettlement,
  getBill,
  listBills,
  listSettlements,
  reportByAgency,
  reportByDate,
  reportByStatus,
  reportPaid,
  reportPending,
  reportSummary,
  updateBill,
  updateSettlement,
} from '../../controllers/bill.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  bulkDeleteBillsBodySchema,
  createBillBodySchema,
  listBillsQuerySchema,
  updateBillBodySchema,
} from '../../validators/bill.validator.js'
import {
  billSettlementParamsSchema,
  createSettlementBodySchema,
  updateSettlementBodySchema,
} from '../../validators/billSettlement.validator.js'
import {
  billReportFilterSchema,
  billReportListQuerySchema,
} from '../../validators/billReport.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()

router.use(authenticate)

// Reports (before /:id to avoid path conflicts)
router.get(
  '/reports/summary',
  requirePermissions(PERMISSIONS.BILLS_READ),
  validate({ query: billReportFilterSchema }),
  reportSummary,
)
router.get(
  '/reports/pending',
  requirePermissions(PERMISSIONS.BILLS_READ),
  validate({ query: billReportListQuerySchema }),
  reportPending,
)
router.get(
  '/reports/paid',
  requirePermissions(PERMISSIONS.BILLS_READ),
  validate({ query: billReportListQuerySchema }),
  reportPaid,
)
router.get(
  '/reports/by-agency',
  requirePermissions(PERMISSIONS.BILLS_READ),
  validate({ query: billReportFilterSchema }),
  reportByAgency,
)
router.get(
  '/reports/by-date',
  requirePermissions(PERMISSIONS.BILLS_READ),
  validate({ query: billReportFilterSchema }),
  reportByDate,
)
router.get(
  '/reports/by-status',
  requirePermissions(PERMISSIONS.BILLS_READ),
  validate({ query: billReportFilterSchema }),
  reportByStatus,
)

router.get('/', requirePermissions(PERMISSIONS.BILLS_READ), validate({ query: listBillsQuerySchema }), listBills)
router.post(
  '/',
  requirePermissions(PERMISSIONS.BILLS_WRITE),
  validate({ body: createBillBodySchema }),
  createBill,
)
router.post(
  '/bulk-delete',
  requirePermissions(PERMISSIONS.BILLS_WRITE),
  validate({ body: bulkDeleteBillsBodySchema }),
  bulkDeleteBills,
)
router.get(
  '/:id',
  requirePermissions(PERMISSIONS.BILLS_READ),
  validate({ params: uuidParamSchema }),
  getBill,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.BILLS_WRITE),
  validate({ params: uuidParamSchema, body: updateBillBodySchema }),
  updateBill,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.BILLS_WRITE),
  validate({ params: uuidParamSchema }),
  deleteBill,
)

router.get(
  '/:id/settlements',
  requirePermissions(PERMISSIONS.BILLS_READ),
  validate({ params: uuidParamSchema }),
  listSettlements,
)
router.post(
  '/:id/settlements',
  requirePermissions(PERMISSIONS.BILLS_WRITE),
  validate({ params: uuidParamSchema, body: createSettlementBodySchema }),
  createSettlement,
)
router.patch(
  '/:id/settlements/:settlementId',
  requirePermissions(PERMISSIONS.BILLS_WRITE),
  validate({ params: billSettlementParamsSchema, body: updateSettlementBodySchema }),
  updateSettlement,
)
router.delete(
  '/:id/settlements/:settlementId',
  requirePermissions(PERMISSIONS.BILLS_WRITE),
  validate({ params: billSettlementParamsSchema }),
  deleteSettlement,
)

export default router
