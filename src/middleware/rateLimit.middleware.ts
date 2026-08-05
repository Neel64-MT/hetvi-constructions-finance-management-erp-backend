import rateLimit from 'express-rate-limit'
import type { Request, Response } from 'express'
import { RedisStore } from 'rate-limit-redis'
import type { Redis } from 'ioredis'
import { env, hasRedis } from '../config/env.js'
import { getRedisSync } from '../config/redis.js'
import { ERROR_CODES } from '../constants/errorCodes.js'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { sendError } from '../shared/responses/apiResponse.js'
import { getRequestId } from '../shared/utils/index.js'

function sendCommand(redis: Redis) {
  return (...args: string[]) =>
    redis.call(args[0], ...args.slice(1)) as Promise<boolean | number | string | Array<boolean | number | string>>
}

function buildStore(prefix: string) {
  const redis = getRedisSync()
  if (!hasRedis() || !redis) return undefined
  return new RedisStore({
    sendCommand: sendCommand(redis),
    prefix,
  })
}

function createLimiter(max: number, message: string) {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    store: undefined,
    handler: (req: Request, res: Response) => {
      sendError(
        res,
        HTTP_STATUS.TOO_MANY_REQUESTS,
        message,
        { code: ERROR_CODES.RATE_LIMIT },
        getRequestId(req),
      )
    },
  })
}

export const globalRateLimiter = createLimiter(env.RATE_LIMIT_MAX, 'Too many requests')
export const authRateLimiter = createLimiter(env.AUTH_RATE_LIMIT_MAX, 'Too many authentication attempts')
export const loginRateLimiter = createLimiter(env.AUTH_LOGIN_RATE_LIMIT_MAX, 'Too many login attempts')
export const passwordResetRateLimiter = createLimiter(
  env.AUTH_RESET_RATE_LIMIT_MAX,
  'Too many password reset attempts',
)
export const uploadRateLimiter = createLimiter(env.UPLOAD_RATE_LIMIT_MAX, 'Too many upload requests')
export const exportRateLimiter = createLimiter(env.EXPORT_RATE_LIMIT_MAX, 'Too many export requests')
export const importRateLimiter = createLimiter(env.IMPORT_RATE_LIMIT_MAX, 'Too many import requests')

/** Call after Redis connects to attach shared store (no-op without Redis). */
export function attachRedisRateLimitStores(): void {
  const pairs: Array<{ limiter: ReturnType<typeof createLimiter>; prefix: string }> = [
    { limiter: globalRateLimiter, prefix: 'rl:finerp:' },
    { limiter: authRateLimiter, prefix: 'rl:finerp:auth:' },
    { limiter: loginRateLimiter, prefix: 'rl:finerp:login:' },
    { limiter: passwordResetRateLimiter, prefix: 'rl:finerp:reset:' },
    { limiter: uploadRateLimiter, prefix: 'rl:finerp:upload:' },
    { limiter: exportRateLimiter, prefix: 'rl:finerp:export:' },
    { limiter: importRateLimiter, prefix: 'rl:finerp:import:' },
  ]
  for (const { limiter, prefix } of pairs) {
    const store = buildStore(prefix)
    if (store) {
      ;(limiter as unknown as { store: unknown }).store = store
    }
  }
}
