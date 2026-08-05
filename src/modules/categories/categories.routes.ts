import { Router } from 'express'
import {
  createCategory,
  deleteCategory,
  getCategory,
  listCategories,
  patchCategoryStatus,
  updateCategory,
} from '../../controllers/category.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  categoryStatusBodySchema,
  createCategoryBodySchema,
  listCategoriesQuerySchema,
  updateCategoryBodySchema,
} from '../../validators/category.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()
router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ query: listCategoriesQuerySchema }), listCategories)
router.get('/:id', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ params: uuidParamSchema }), getCategory)
router.post('/', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ body: createCategoryBodySchema }), createCategory)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: updateCategoryBodySchema }),
  updateCategory,
)
router.patch(
  '/:id/status',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: categoryStatusBodySchema }),
  patchCategoryStatus,
)
router.delete('/:id', requirePermissions(PERMISSIONS.MASTERS_WRITE), validate({ params: uuidParamSchema }), deleteCategory)

export default router
