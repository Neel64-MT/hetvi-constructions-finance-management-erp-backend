import { Router } from 'express'
import {
  adminPing,
  forgotPassword,
  login,
  logout,
  logoutAll,
  me,
  refresh,
  resetPassword,
  signup,
  updateMe,
} from '../controllers/auth.controller.js'
import { authenticate, optionalAuthenticate } from '../middleware/authenticate.middleware.js'
import { requireRoles } from '../middleware/authorize.middleware.js'
import { requireTrustedOrigin } from '../middleware/csrfOrigin.middleware.js'
import {
  authRateLimiter,
  loginRateLimiter,
  passwordResetRateLimiter,
} from '../middleware/rateLimit.middleware.js'
import { validate } from '../middleware/validate.middleware.js'
import { ROLE_CODES } from '../constants/permissions.js'
import {
  forgotPasswordBodySchema,
  loginBodySchema,
  resetPasswordBodySchema,
  signupBodySchema,
  updateMeBodySchema,
} from '../validators/auth.validator.js'

const router = Router()

router.use(authRateLimiter)

router.post('/login', loginRateLimiter, validate({ body: loginBodySchema }), login)
router.post('/signup', validate({ body: signupBodySchema }), signup)
router.post('/refresh', requireTrustedOrigin, refresh)
router.post('/logout', requireTrustedOrigin, optionalAuthenticate, logout)
router.post('/logout-all', authenticate, logoutAll)
router.post(
  '/forgot-password',
  passwordResetRateLimiter,
  validate({ body: forgotPasswordBodySchema }),
  forgotPassword,
)
router.post(
  '/reset-password',
  passwordResetRateLimiter,
  validate({ body: resetPasswordBodySchema }),
  resetPassword,
)

router.get('/me', authenticate, me)
router.patch('/me', authenticate, validate({ body: updateMeBodySchema }), updateMe)
router.get('/admin/ping', authenticate, requireRoles(ROLE_CODES.ADMIN), adminPing)

export default router
