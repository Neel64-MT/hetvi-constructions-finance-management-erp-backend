import { getRedis } from '../../../config/redis.js'
import { logger } from '../../../config/logger.js'

/**
 * Distributed lock via Redis SET NX PX.
 * When Redis is unavailable, returns acquired=true (single-instance assumption).
 */
export async function acquireRedisLock(
  key: string,
  ttlMs: number,
): Promise<{ acquired: boolean; unlock: () => Promise<void> }> {
  const redis = await getRedis()
  if (!redis) {
    return {
      acquired: true,
      unlock: async () => undefined,
    }
  }

  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const ok = await redis.call('SET', key, token, 'PX', String(ttlMs), 'NX')
  if (ok !== 'OK') {
    return { acquired: false, unlock: async () => undefined }
  }

  return {
    acquired: true,
    unlock: async () => {
      try {
        const current = await redis.get(key)
        if (current === token) await redis.del(key)
      } catch (err) {
        logger.warn({ err, key }, 'Failed to release Redis lock')
      }
    },
  }
}
