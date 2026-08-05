import { Router } from 'express'
import {
  createSubCategory,
  deleteSubCategory,
  getSubCategory,
  listSubCategories,
  patchSubCategoryStatus,
  updateSubCategory,
} from '../../controllers/subCategory.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createSubCategoryBodySchema,
  listSubCategoriesQuerySchema,
  subCategoryStatusBodySchema,
  updateSubCategoryBodySchema,
} from '../../validators/subCategory.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()
router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.MASTERS_READ),
  validate({ query: listSubCategoriesQuerySchema }),
  listSubCategories,
)
router.get('/:id', requirePermissions(PERMISSIONS.MASTERS_READ), validate({ params: uuidParamSchema }), getSubCategory)
router.post(
  '/',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ body: createSubCategoryBodySchema }),
  createSubCategory,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: updateSubCategoryBodySchema }),
  updateSubCategory,
)
router.patch(
  '/:id/status',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema, body: subCategoryStatusBodySchema }),
  patchSubCategoryStatus,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.MASTERS_WRITE),
  validate({ params: uuidParamSchema }),
  deleteSubCategory,
)

export default router
