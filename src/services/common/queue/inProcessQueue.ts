import { logger } from '../../../config/logger.js'

export type QueueJob = {
  id: string
  type: string
  payload: Record<string, unknown>
  attempts: number
  maxAttempts: number
}

export type QueueHandler = (job: QueueJob) => Promise<void>

/**
 * In-process async queue with retry. Interface is Bull-ready for future Redis.
 */
export class InProcessQueue {
  private readonly handlers = new Map<string, QueueHandler>()
  private running = 0
  private readonly maxConcurrent = 4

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
}

export const notificationQueue = new InProcessQueue()
