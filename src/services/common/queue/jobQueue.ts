export type QueueJob = {
  id: string
  type: string
  payload: Record<string, unknown>
  attempts: number
  maxAttempts: number
}

export type QueueHandler = (job: QueueJob) => Promise<void>

export interface JobQueue {
  readonly name: 'memory' | 'redis'
  register(type: string, handler: QueueHandler): void
  enqueue(type: string, payload: Record<string, unknown>, maxAttempts?: number): void
  close(): Promise<void>
}

export const JOB_TYPES = {
  NOTIFICATION_DELIVER: 'notification.deliver',
  EMAIL_SEND: 'email.send',
  IMPORT_PROCESS: 'import.process',
  EXPORT_GENERATE: 'export.generate',
} as const
