import { Router } from 'express'
import {
  deleteFile,
  downloadFile,
  getFileMeta,
  uploadFile,
} from '../../controllers/file.controller.js'
import { authenticate } from '../../middleware/authenticate.middleware.js'
import { requirePermissions } from '../../middleware/authorize.middleware.js'
import { uploadRateLimiter } from '../../middleware/rateLimit.middleware.js'
import { uploadSingle } from '../../middleware/upload.middleware.js'
import { validate } from '../../middleware/validate.middleware.js'
import { PERMISSIONS } from '../../constants/permissions.js'
import { uuidParamSchema } from '../../validators/common.validator.js'
import { uploadModuleQuerySchema } from '../../validators/commonFeatures.validator.js'

const router = Router()
router.use(authenticate)

router.post(
  '/upload',
  uploadRateLimiter,
  requirePermissions(PERMISSIONS.FILES_UPLOAD),
  validate({ query: uploadModuleQuerySchema }),
  uploadSingle,
  uploadFile,
)
router.get(
  '/:id/download',
  requirePermissions(PERMISSIONS.FILES_READ),
  validate({ params: uuidParamSchema }),
  downloadFile,
)
router.get('/:id', requirePermissions(PERMISSIONS.FILES_READ), validate({ params: uuidParamSchema }), getFileMeta)
router.delete(
  '/:id',
  requirePermissions(PERMISSIONS.FILES_UPLOAD),
  validate({ params: uuidParamSchema }),
  deleteFile,
)

export default router
