import { logger } from '../../../config/logger.js'
import type { JobQueue, QueueHandler, QueueJob } from './jobQueue.js'

/**
 * In-process async queue with retry. Used when REDIS_URL is unset.
 */
export class InProcessQueue implements JobQueue {
  readonly name = 'memory' as const
  private readonly handlers = new Map<string, QueueHandler>()
  private running = 0
  private readonly maxConcurrent: number

  constructor(maxConcurrent = 4) {
    this.maxConcurrent = maxConcurrent
  }

  register(type: string, handler: QueueHandler): void {
    this.handlers.set(type, handler)
  }

  enqueue(type: string, payload: Record<string, unknown>, maxAttempts = 3): void {
    const job: QueueJob = {
      id: `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      payload,
      attempts: 0,
      maxAttempts,
    }
    setImmediate(() => {
      void this.process(job)
    })
  }

  private async process(job: QueueJob): Promise<void> {
    const handler = this.handlers.get(job.type)
    if (!handler) {
      logger.warn({ job }, 'No queue handler registered')
      return
    }
    while (this.running >= this.maxConcurrent) {
      await new Promise((r) => setTimeout(r, 25))
    }
    this.running++
    try {
      job.attempts++
      await handler(job)
    } catch (err) {
      logger.warn({ err, job }, 'Queue job failed')
      if (job.attempts < job.maxAttempts) {
        const delay = Math.min(30_000, 500 * 2 ** (job.attempts - 1))
        setTimeout(() => {
          void this.process(job)
        }, delay)
      }
    } finally {
      this.running--
    }
  }

  async close(): Promise<void> {
    const deadline = Date.now() + 5_000
    while (this.running > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50))
    }
  }
}
