import { Router } from 'express'
import {
  createUser,
  deleteUser,
  getUser,
  listUsers,
  patchUserStatus,
  updateUser,
} from '../../controllers/user.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  createUserBodySchema,
  listUsersQuerySchema,
  updateUserBodySchema,
  userStatusBodySchema,
} from '../../validators/user.validator.js'
import { uuidParamSchema } from '../../validators/common.validator.js'

const router = Router()
router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.AUTH_MANAGE), validate({ query: listUsersQuerySchema }), listUsers)
router.get('/:id', requirePermissions(PERMISSIONS.AUTH_MANAGE), validate({ params: uuidParamSchema }), getUser)
router.post('/', requirePermissions(PERMISSIONS.AUTH_MANAGE), validate({ body: createUserBodySchema }), createUser)
router.patch(
  '/:id',
  requirePermissions(PERMISSIONS.AUTH_MANAGE),
  validate({ params: uuidParamSchema, body: updateUserBodySchema }),
  updateUser,
)
router.patch(
  '/:id/status',
  requirePermissions(PERMISSIONS.AUTH_MANAGE),
  validate({ params: uuidParamSchema, body: userStatusBodySchema }),
  patchUserStatus,
)
router.delete('/:id', requirePermissions(PERMISSIONS.AUTH_MANAGE), validate({ params: uuidParamSchema }), deleteUser)

export default router
