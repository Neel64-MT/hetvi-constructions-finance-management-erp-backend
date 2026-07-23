import rateLimit from 'express-rate-limit'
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

export const globalRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  store: undefined,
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
  store: undefined,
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

/** Call after Redis connects to attach shared store (no-op without Redis). */
export function attachRedisRateLimitStores(): void {
  const globalStore = buildStore('rl:finerp:')
  const authStore = buildStore('rl:finerp:auth:')
  if (globalStore) {
    ;(globalRateLimiter as unknown as { store: unknown }).store = globalStore
  }
  if (authStore) {
    ;(authRateLimiter as unknown as { store: unknown }).store = authStore
  }
}
