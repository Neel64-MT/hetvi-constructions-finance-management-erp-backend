import { Router } from 'express'
import {
  listNotificationTemplates,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  sendNotification,
  unreadNotificationCount,
} from '../../controllers/notification.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { uuidParamSchema } from '../../validators/common.validator.js'
import {
  listNotificationsQuerySchema,
  sendNotificationBodySchema,
} from '../../validators/commonFeatures.validator.js'

const router = Router()
router.use(authenticate)

router.get(
  '/',
  requirePermissions(PERMISSIONS.NOTIFICATIONS_READ),
  validate({ query: listNotificationsQuerySchema }),
  listNotifications,
)
router.get(
  '/unread-count',
  requirePermissions(PERMISSIONS.NOTIFICATIONS_READ),
  unreadNotificationCount,
)
router.get(
  '/templates',
  requirePermissions(PERMISSIONS.NOTIFICATIONS_READ),
  listNotificationTemplates,
)
router.patch(
  '/read-all',
  requirePermissions(PERMISSIONS.NOTIFICATIONS_READ),
  markAllNotificationsRead,
)
router.patch(
  '/:id/read',
  requirePermissions(PERMISSIONS.NOTIFICATIONS_READ),
  validate({ params: uuidParamSchema }),
  markNotificationRead,
)
router.post(
  '/send',
  requirePermissions(PERMISSIONS.NOTIFICATIONS_WRITE),
  validate({ body: sendNotificationBodySchema }),
  sendNotification,
)

export default router
