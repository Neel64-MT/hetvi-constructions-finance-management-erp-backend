import rateLimit from 'express-rate-limit'
import { env } from '../config/env.js'
import { ERROR_CODES } from '../constants/errorCodes.js'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { sendError } from '../shared/responses/apiResponse.js'
import { getRequestId } from '../shared/utils/index.js'

export const globalRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    sendError(
      res,
      HTTP_STATUS.TOO_MANY_REQUESTS,
      'Too many requests',
      { code: ERROR_CODES.RATE_LIMIT },
      getRequestId(req),
    )
  },
})

export const authRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    sendError(
      res,
      HTTP_STATUS.TOO_MANY_REQUESTS,
      'Too many authentication attempts',
      { code: ERROR_CODES.RATE_LIMIT },
      getRequestId(req),
    )
  },
})
