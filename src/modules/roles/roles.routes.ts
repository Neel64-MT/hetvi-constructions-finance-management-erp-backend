import { Router } from 'express'
import {
  createRole,
  deleteRole,
  getRole,
  listRoles,
  patchRoleStatus,
  updateRole,
} from '../../controllers/role.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createRoleBodySchema,
  listRolesQuerySchema,
  roleStatusBodySchema,
  updateRoleBodySchema,
} from '../../validators/role.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()

router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.AUTH_MANAGE), validate({ query: listRolesQuerySchema }), listRoles)
router.get(
  '/:id',
  requirePermissions(PERMISSIONS.AUTH_MANAGE),
  validate({ params: uuidParamSchema }),
  getRole,
)
router.post(
  '/',
  requirePermissions(PERMISSIONS.AUTH_MANAGE),
  validate({ body: createRoleBodySchema }),
  createRole,
)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.AUTH_MANAGE),
  validate({ params: uuidParamSchema, body: updateRoleBodySchema }),
  updateRole,
)
router.patch(
  '/:id/status',
  requirePermissions(PERMISSIONS.AUTH_MANAGE),
  validate({ params: uuidParamSchema, body: roleStatusBodySchema }),
  patchRoleStatus,
)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.AUTH_MANAGE),
  validate({ params: uuidParamSchema }),
  deleteRole,
)

export default router
