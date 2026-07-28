import { Router } from 'express'
import authRoutes from './auth.routes.js'
import healthRoutes from './health.routes.js'
import banksRoutes from '../modules/banks/banks.routes.js'
import rolesRoutes from '../modules/roles/roles.routes.js'
import usersRoutes from '../modules/users/users.routes.js'
import districtsRoutes from '../modules/districts/districts.routes.js'
import secondarySitesRoutes from '../modules/secondary-sites/secondary-sites.routes.js'
import agenciesRoutes from '../modules/agencies/agencies.routes.js'
import categoriesRoutes from '../modules/categories/categories.routes.js'
import subCategoriesRoutes from '../modules/sub-categories/sub-categories.routes.js'
import partnersRoutes from '../modules/partners/partners.routes.js'
import settingsRoutes from '../modules/settings/settings.routes.js'
import bankEntriesRoutes from '../modules/bank-entries/bank-entries.routes.js'
import cashEntriesRoutes from '../modules/cash-entries/cash-entries.routes.js'
import incomesRoutes from '../modules/incomes/incomes.routes.js'
import expensesRoutes from '../modules/expenses/expenses.routes.js'
import {
  bankOpeningBalanceRouter,
  cashDailyBalancesRouter,
  openingRouter,
  transfersRouter,
} from '../modules/finance/finance.routes.js'
import billsRoutes from '../modules/bills/bills.routes.js'
import investorsRoutes from '../modules/investors/investors.routes.js'
import investmentsRoutes from '../modules/investments/investments.routes.js'
import loansRoutes from '../modules/loans/loans.routes.js'
import dashboardRoutes from '../modules/dashboard/dashboard.routes.js'
import filesRoutes from '../modules/files/files.routes.js'
import exportsRoutes from '../modules/exports/exports.routes.js'
import importsRoutes from '../modules/imports/imports.routes.js'
import notificationsRoutes from '../modules/notifications/notifications.routes.js'
import auditLogsRoutes from '../modules/audit-logs/audit-logs.routes.js'
import activityLogsRoutes from '../modules/activity-logs/activity-logs.routes.js'
import searchRoutes from '../modules/search/search.routes.js'
import lookupsRoutes from '../modules/lookups/lookups.routes.js'

const router = Router()

router.use('/health', healthRoutes)
router.use('/auth', authRoutes)
router.use('/lookups', lookupsRoutes)
router.use('/banks', banksRoutes)
router.use('/banks', bankOpeningBalanceRouter)
router.use('/roles', rolesRoutes)
router.use('/users', usersRoutes)
router.use('/districts', districtsRoutes)
router.use('/secondary-sites', secondarySitesRoutes)
router.use('/agencies', agenciesRoutes)
router.use('/categories', categoriesRoutes)
router.use('/sub-categories', subCategoriesRoutes)
router.use('/partners', partnersRoutes)
router.use('/settings', settingsRoutes)
router.use('/bank-entries', bankEntriesRoutes)
router.use('/cash-entries', cashEntriesRoutes)
router.use('/incomes', incomesRoutes)
router.use('/expenses', expensesRoutes)
router.use('/transfers', transfersRouter)
router.use('/finance/opening-balances', openingRouter)
router.use('/finance/cash-daily-balances', cashDailyBalancesRouter)
router.use('/bills', billsRoutes)
router.use('/investors', investorsRoutes)
router.use('/investments', investmentsRoutes)
router.use('/loans', loansRoutes)
router.use('/dashboard', dashboardRoutes)
router.use('/files', filesRoutes)
router.use('/exports', exportsRoutes)
router.use('/imports', importsRoutes)
router.use('/notifications', notificationsRoutes)
router.use('/audit-logs', auditLogsRoutes)
router.use('/activity-logs', activityLogsRoutes)
router.use('/search', searchRoutes)

export default router
