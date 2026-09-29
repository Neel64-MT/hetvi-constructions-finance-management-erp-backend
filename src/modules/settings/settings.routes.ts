import { Router } from 'express'
import {
  getSettingByKey,
  getSettings,
  patchSettingByKey,
  patchSettings,
} from '../../controllers/setting.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import {
  patchSettingByKeyBodySchema,
  patchSettingsBodySchema,
  settingsKeyParamSchema,
} from '../../validators/setting.validator.js'

const router = Router()
router.use(authenticate)

router.get('/', requirePermissions(PERMISSIONS.SETTINGS_READ), getSettings)
router.patch(
  '/',
  requirePermissions(PERMISSIONS.SETTINGS_WRITE),
  validate({ body: patchSettingsBodySchema }),
  patchSettings,
)
router.get(
  '/:key',
  requirePermissions(PERMISSIONS.SETTINGS_READ),
  validate({ params: settingsKeyParamSchema }),
  getSettingByKey,
)
router.patch(
  '/:key',
  requirePermissions(PERMISSIONS.SETTINGS_WRITE),
  validate({ params: settingsKeyParamSchema, body: patchSettingByKeyBodySchema }),
  patchSettingByKey,
)

export default router
