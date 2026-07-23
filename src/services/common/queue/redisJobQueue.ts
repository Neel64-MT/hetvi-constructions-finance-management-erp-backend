import { Queue, Worker, type Job } from 'bullmq'
import type { Redis } from 'ioredis'
import { env } from '../../../config/env.js'
import { logger } from '../../../config/logger.js'
import type { JobQueue, QueueHandler, QueueJob } from './jobQueue.js'

const QUEUE_NAME = 'finerp-jobs'

/**
 * BullMQ-backed queue when REDIS_URL is configured.
 */
export class RedisJobQueue implements JobQueue {
  readonly name = 'redis' as const
  private readonly handlers = new Map<string, QueueHandler>()
  private readonly queue: Queue
  private worker: Worker | null = null
  private readonly connection: Redis

  constructor(redis: Redis) {
    this.connection = redis
    this.queue = new Queue(QUEUE_NAME, {
      connection: redis.duplicate(),
      defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 200,
        attempts: 3,
        backoff: { type: 'exponential', delay: 500 },
      },
    })
  }

  register(type: string, handler: QueueHandler): void {
    this.handlers.set(type, handler)
    this.ensureWorker()
  }

  enqueue(type: string, payload: Record<string, unknown>, maxAttempts = 3): void {
    void this.queue
      .add(
        type,
        { type, payload },
        {
          attempts: maxAttempts,
          jobId: `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        },
      )
      .catch((err) => logger.error({ err, type }, 'Failed to enqueue Redis job'))
  }

  private ensureWorker(): void {
    if (this.worker) return
    this.worker = new Worker(
      QUEUE_NAME,
      async (job: Job<{ type: string; payload: Record<string, unknown> }>) => {
        const type = job.name || job.data.type
        const handler = this.handlers.get(type)
        if (!handler) {
          logger.warn({ type }, 'No Redis queue handler registered')
          return
        }
        const queueJob: QueueJob = {
          id: String(job.id),
          type,
          payload: job.data.payload ?? {},
          attempts: job.attemptsMade + 1,
          maxAttempts: job.opts.attempts ?? 3,
        }
        await handler(queueJob)
      },
      {
        connection: this.connection.duplicate() as never,
        concurrency: env.QUEUE_CONCURRENCY,
      },
    )
    this.worker.on('failed', (job, err) => {
      logger.warn({ err, jobId: job?.id, name: job?.name }, 'Redis queue job failed')
    })
  }

  async close(): Promise<void> {
    await this.worker?.close()
    await this.queue.close()
  }
}
