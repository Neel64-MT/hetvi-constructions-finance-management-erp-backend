import { Router } from 'express'
import {
  getOpeningBalances,
  patchBankOpeningBalance,
  patchCashOpeningBalance,
  transferBankToCash,
  transferCashToBank,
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
  createTransferBodySchema,
  patchBankOpeningBalanceSchema,
  patchCashOpeningBalanceSchema,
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
