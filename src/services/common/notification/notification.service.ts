import type { NotificationChannel, Prisma } from '@prisma/client'
import type { Request } from 'express'
import { env } from '../../../config/env.js'
import { AuditAction } from '../../../enums/auditAction.enum.js'
import { notificationRepository } from '../../../repositories/notification.repository.js'
import { logCommonAudit } from '../../../shared/audit/auditCommon.js'
import { NotFoundError, ValidationAppError } from '../../../shared/exceptions/AppError.js'
import { buildSkipTake, paginatedResult } from '../../../shared/utils/listQuery.js'
import { logActivity } from '../activity/activityLog.service.js'
import { getJobQueue } from '../queue/index.js'
import { JOB_TYPES } from '../queue/jobQueue.js'
import { channelAdapters } from './channels.js'

export function renderTemplate(template: string, data: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    const value = data[key]
    if (value == null) return ''
    return String(value).replace(/[<>&"']/g, (ch) => {
      switch (ch) {
        case '<':
          return '&lt;'
        case '>':
          return '&gt;'
        case '&':
          return '&amp;'
        case '"':
          return '&quot;'
        case "'":
          return '&#39;'
        default:
          return ch
      }
    })
  })
}

/** Register after initJobQueue() so Redis/in-process swap does not drop the handler. */
export function ensureNotificationWorker(): void {
  // Always (re)bind to the current queue instance after init may have swapped it.
  getJobQueue().register(JOB_TYPES.NOTIFICATION_DELIVER, async (job) => {
    const notificationId = String(job.payload.notificationId)
    const row = await notificationRepository.findById(notificationId)
    if (!row) return
    const adapter = channelAdapters[row.channel]
    try {
      await notificationRepository.updateStatus(notificationId, {
        status: 'pending',
        attempts: row.attempts + 1,
      })
      await adapter.deliver({
        notificationId,
        userId: row.userId,
        title: row.title,
        body: row.body,
        payload: (row.payload ?? {}) as Record<string, unknown>,
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Delivery failed'
      await notificationRepository.updateStatus(notificationId, {
        status: job.attempts >= job.maxAttempts ? 'failed' : 'pending',
        attempts: job.attempts,
        lastError: message,
      })
      throw err
    }
  })
}

export class NotificationService {
  async enqueue(input: {
    userId: string
    channel: NotificationChannel
    templateKey?: string
    title?: string
    body?: string
    data?: Record<string, unknown>
    payload?: Record<string, unknown>
    req?: Request
  }) {
    const data = { appName: env.APP_NAME, ...(input.data ?? {}) }
    let title = input.title ?? 'Notification'
    let body = input.body ?? ''
    let templateKey = input.templateKey

    if (templateKey) {
      const tpl = await notificationRepository.findTemplateByKey(templateKey)
      if (!tpl) {
        throw new ValidationAppError('Unknown notification template', [
          { field: 'templateKey', message: `Template ${templateKey} not found` },
        ])
      }
      if (tpl.subject) title = renderTemplate(tpl.subject, data)
      body = renderTemplate(tpl.bodyTemplate, data)
    }

    if (!body) {
      throw new ValidationAppError('Notification body is required', [
        { field: 'body', message: 'Provide body or a valid templateKey' },
      ])
    }

    const row = await notificationRepository.create({
      userId: input.userId,
      channel: input.channel,
      templateKey,
      title,
      body,
      payload: (input.payload ?? data) as Prisma.InputJsonValue,
      status: 'pending',
    })

    ensureNotificationWorker()
    getJobQueue().enqueue(JOB_TYPES.NOTIFICATION_DELIVER, { notificationId: row.id })

    await logCommonAudit(input.req, AuditAction.NOTIFICATIONS_SEND, 'Notification', row.id, {
      channel: input.channel,
      templateKey,
      userId: input.userId,
    })
    await logActivity({
      req: input.req,
      category: 'system',
      action: 'notifications.send',
      module: 'notifications',
      resourceType: 'Notification',
      resourceId: row.id,
      message: `Queued ${input.channel} notification for user ${input.userId}`,
    })

    return this.mapNotification(row)
  }

  async listForUser(
    userId: string,
    query: { page: number; limit: number; status?: string; channel?: string },
  ) {
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(query.status ? { status: query.status as never } : {}),
      ...(query.channel ? { channel: query.channel as never } : {}),
    }
    const { skip, take } = buildSkipTake(query.page, query.limit)
    const [rows, total] = await notificationRepository.list(where, skip, take, {
      createdAt: 'desc',
    })
    return paginatedResult(
      rows.map((r) => this.mapNotification(r)),
      query.page,
      query.limit,
      total,
    )
  }

  async markRead(id: string, userId: string) {
    const row = await notificationRepository.findByIdForUser(id, userId)
    if (!row) throw new NotFoundError('Notification not found')
    const updated = await notificationRepository.updateStatus(id, {
      status: 'read',
      readAt: new Date(),
    })
    return this.mapNotification(updated)
  }

  async markAllRead(userId: string) {
    const result = await notificationRepository.markAllReadForUser(userId)
    return { count: result.count }
  }

  async unreadCount(userId: string) {
    const count = await notificationRepository.countUnread(userId)
    return { count }
  }

  async listTemplates() {
    const rows = await notificationRepository.listTemplates()
    return rows.map((t) => ({
      id: t.id,
      key: t.key,
      channel: t.channel,
      subject: t.subject,
      bodyTemplate: t.bodyTemplate,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    }))
  }

  mapNotification(row: {
    id: string
    userId: string
    channel: string
    templateKey: string | null
    title: string
    body: string
    payload: unknown
    status: string
    attempts: number
    lastError: string | null
    scheduledAt: Date | null
    sentAt: Date | null
    readAt: Date | null
    createdAt: Date
  }) {
    return {
      id: row.id,
      userId: row.userId,
      channel: row.channel,
      templateKey: row.templateKey,
      title: row.title,
      body: row.body,
      payload: row.payload,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError,
      scheduledAt: row.scheduledAt?.toISOString() ?? null,
      sentAt: row.sentAt?.toISOString() ?? null,
      readAt: row.readAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    }
  }
}

export const notificationService = new NotificationService()
