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
} from '../controllers/auth.controller.js'
import { authenticate, optionalAuthenticate } from '../middleware/authenticate.middleware.js'
import { requireRoles } from '../middleware/authorize.middleware.js'
import { authRateLimiter } from '../middleware/rateLimit.middleware.js'
import { validate } from '../middleware/validate.middleware.js'
import { ROLE_CODES } from '../constants/permissions.js'
import {
  forgotPasswordBodySchema,
  loginBodySchema,
  resetPasswordBodySchema,
  signupBodySchema,
} from '../validators/auth.validator.js'

const router = Router()

router.use(authRateLimiter)

router.post('/login', validate({ body: loginBodySchema }), login)
router.post('/signup', validate({ body: signupBodySchema }), signup)
router.post('/refresh', refresh)
router.post('/logout', optionalAuthenticate, logout)
router.post('/logout-all', authenticate, logoutAll)
router.post('/forgot-password', validate({ body: forgotPasswordBodySchema }), forgotPassword)
router.post('/reset-password', validate({ body: resetPasswordBodySchema }), resetPassword)

router.get('/me', authenticate, me)
router.get('/admin/ping', authenticate, requireRoles(ROLE_CODES.ADMIN), adminPing)

export default router
