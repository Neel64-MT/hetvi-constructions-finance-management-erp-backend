import { Redis } from 'ioredis'
import { env, hasRedis } from './env.js'
import { logger } from './logger.js'

export type RedisLike = Redis

let client: Redis | null = null
let connectPromise: Promise<Redis | null> | null = null

/**
 * Lazy Redis client. Returns null when REDIS_URL is unset.
 */
export async function getRedis(): Promise<Redis | null> {
  if (!hasRedis()) return null
  if (client) return client
  if (connectPromise) return connectPromise

  connectPromise = (async () => {
    try {
      const redis = new Redis(env.REDIS_URL!, {
        maxRetriesPerRequest: null,
        enableReadyCheck: true,
        lazyConnect: true,
      })
      await redis.connect()
      client = redis
      logger.info('Redis connected')
      return client
    } catch (err) {
      logger.error({ err }, 'Failed to connect to Redis — falling back to in-memory')
      client = null
      return null
    }
  })()

  return connectPromise
}

export function getRedisSync(): Redis | null {
  return client
}

export async function disconnectRedis(): Promise<void> {
  if (client) {
    try {
      await client.quit()
    } catch {
      // ignore
    }
    client = null
    connectPromise = null
  }
}

export function cacheBackendName(): 'redis' | 'memory' {
  return client ? 'redis' : 'memory'
}
