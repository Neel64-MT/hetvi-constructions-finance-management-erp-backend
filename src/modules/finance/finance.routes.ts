import { Router } from 'express'
import {
  deleteTransfer,
  getOpeningBalances,
  getTransfer,
  listOpenBankToPartnerTransfers,
  patchBankOpeningBalance,
  patchCashOpeningBalance,
  transferBankToBank,
  transferBankToCash,
  transferBankToPartner,
  transferCashToBank,
  transferPartnerToCash,
  updateTransfer,
} from '../../controllers/finance.controller.js'
import {
  closeCashDay,
  getCashDailyBalance,
  listCashDailyBalances,
} from '../../controllers/cashDayClose.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { uuidParamSchema } from '../../validators/common.validator.js'
import {
  createBankToBankBodySchema,
  createBankToPartnerBodySchema,
  createPartnerToCashBodySchema,
  createTransferBodySchema,
  listOpenBankToPartnerQuerySchema,
  patchBankOpeningBalanceSchema,
  patchCashOpeningBalanceSchema,
  updateTransferBodySchema,
} from '../../validators/transfer.validator.js'
import {
  cashDailyBalanceDateParamSchema,
  closeCashDayBodySchema,
  listCashDailyBalancesQuerySchema,
} from '../../validators/cashDayClose.validator.js'

const transfersRouter = Router()
transfersRouter.use(authenticate)
transfersRouter.post(
  '/bank-to-cash',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: createTransferBodySchema }),
  transferBankToCash,
)
transfersRouter.post(
  '/cash-to-bank',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: createTransferBodySchema }),
  transferCashToBank,
)
transfersRouter.post(
  '/bank-to-bank',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: createBankToBankBodySchema }),
  transferBankToBank,
)
transfersRouter.post(
  '/bank-to-partner',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: createBankToPartnerBodySchema }),
  transferBankToPartner,
)
transfersRouter.post(
  '/partner-to-cash',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: createPartnerToCashBodySchema }),
  transferPartnerToCash,
)
transfersRouter.get(
  '/open-bank-to-partner',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ query: listOpenBankToPartnerQuerySchema }),
  listOpenBankToPartnerTransfers,
)
transfersRouter.get(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ params: uuidParamSchema }),
  getTransfer,
)
transfersRouter.patch(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema, body: updateTransferBodySchema }),
  updateTransfer,
)
transfersRouter.delete(
  '/:id',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema }),
  deleteTransfer,
)

const openingRouter = Router()
openingRouter.use(authenticate)
openingRouter.get('/', requirePermissions(PERMISSIONS.FINANCE_READ), getOpeningBalances)
openingRouter.patch(
  '/cash',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: patchCashOpeningBalanceSchema }),
  patchCashOpeningBalance,
)

const cashDailyBalancesRouter = Router()
cashDailyBalancesRouter.use(authenticate)
cashDailyBalancesRouter.get(
  '/',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ query: listCashDailyBalancesQuerySchema }),
  listCashDailyBalances,
)
cashDailyBalancesRouter.post(
  '/close',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ body: closeCashDayBodySchema }),
  closeCashDay,
)
cashDailyBalancesRouter.get(
  '/:date',
  requirePermissions(PERMISSIONS.FINANCE_READ),
  validate({ params: cashDailyBalanceDateParamSchema }),
  getCashDailyBalance,
)

export { transfersRouter, openingRouter, cashDailyBalancesRouter }

export const bankOpeningBalanceRouter = Router()
bankOpeningBalanceRouter.use(authenticate)
bankOpeningBalanceRouter.patch(
  '/:id/opening-balance',
  requirePermissions(PERMISSIONS.FINANCE_WRITE),
  validate({ params: uuidParamSchema, body: patchBankOpeningBalanceSchema }),
  patchBankOpeningBalance,
)
