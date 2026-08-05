import { env } from '../../../config/env.js'
import { getRedis } from '../../../config/redis.js'
import { logger } from '../../../config/logger.js'
import type { JobQueue } from './jobQueue.js'
import { InProcessQueue } from './inProcessQueue.js'
import { RedisJobQueue } from './redisJobQueue.js'

let queue: JobQueue = new InProcessQueue(env.QUEUE_CONCURRENCY)
let initialized = false

export async function initJobQueue(): Promise<JobQueue> {
  if (initialized) return queue
  const redis = await getRedis()
  if (redis) {
    try {
      queue = new RedisJobQueue(redis)
      logger.info('Job queue using Redis/BullMQ')
    } catch (err) {
      // Keep the default InProcessQueue instance so any handlers registered
      // during module load are not orphaned on a discarded queue.
      logger.error({ err }, 'Failed to init Redis job queue — using in-process')
    }
  } else {
    // Do not replace the default InProcessQueue — routes/services may already
    // have registered workers on it before bootstrap calls initJobQueue().
    logger.info('Job queue using in-process memory')
  }
  initialized = true
  return queue
}

export function getJobQueue(): JobQueue {
  return queue
}

/** @deprecated Use getJobQueue() — kept for gradual migration */
export const notificationQueue = {
  register: (type: string, handler: Parameters<JobQueue['register']>[1]) =>
    getJobQueue().register(type, handler),
  enqueue: (type: string, payload: Record<string, unknown>, maxAttempts?: number) =>
    getJobQueue().enqueue(type, payload, maxAttempts),
}

export function queueBackendName(): 'memory' | 'redis' {
  return queue.name
}
