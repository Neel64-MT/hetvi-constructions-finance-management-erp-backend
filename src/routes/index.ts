import { Router } from 'express'
import authRoutes from './auth.routes.js'
import healthRoutes from './health.routes.js'
import banksRoutes from '../modules/banks/banks.routes.js'
import rolesRoutes from '../modules/roles/roles.routes.js'
import usersRoutes from '../modules/users/users.routes.js'
import districtsRoutes from '../modules/districts/districts.routes.js'
import agenciesRoutes from '../modules/agencies/agencies.routes.js'
import categoriesRoutes from '../modules/categories/categories.routes.js'
import subCategoriesRoutes from '../modules/sub-categories/sub-categories.routes.js'
import settingsRoutes from '../modules/settings/settings.routes.js'

const router = Router()

router.use('/health', healthRoutes)
router.use('/auth', authRoutes)
router.use('/banks', banksRoutes)
router.use('/roles', rolesRoutes)
router.use('/users', usersRoutes)
router.use('/districts', districtsRoutes)
router.use('/agencies', agenciesRoutes)
router.use('/categories', categoriesRoutes)
router.use('/sub-categories', subCategoriesRoutes)
router.use('/settings', settingsRoutes)

export default router
