import type { NotificationChannel } from '@prisma/client'
import { env } from '../../../config/env.js'
import { logger } from '../../../config/logger.js'
import { notificationRepository } from '../../../repositories/notification.repository.js'

export interface NotificationChannelAdapter {
  readonly channel: NotificationChannel
  deliver(input: {
    notificationId: string
    userId: string
    title: string
    body: string
    payload: Record<string, unknown>
  }): Promise<void>
}

export class InAppChannel implements NotificationChannelAdapter {
  readonly channel = 'in_app' as const

  async deliver(input: { notificationId: string }): Promise<void> {
    await notificationRepository.updateStatus(input.notificationId, {
      status: 'sent',
      sentAt: new Date(),
      lastError: null,
    })
  }
}

export class EmailChannel implements NotificationChannelAdapter {
  readonly channel = 'email' as const

  async deliver(input: {
    notificationId: string
    userId: string
    title: string
    body: string
  }): Promise<void> {
    if (!env.EMAIL_ENABLED) {
      logger.info({ notificationId: input.notificationId }, 'Email disabled; marking notification sent (no-op)')
      await notificationRepository.updateStatus(input.notificationId, {
        status: 'sent',
        sentAt: new Date(),
        lastError: null,
      })
      return
    }
    // SMTP wiring reserved for a later phase (nodemailer)
    logger.info(
      { toUserId: input.userId, subject: input.title, smtpHost: env.SMTP_HOST },
      'Email channel stub: would send message',
    )
    await notificationRepository.updateStatus(input.notificationId, {
      status: 'sent',
      sentAt: new Date(),
      lastError: null,
    })
  }
}

export class SmsChannel implements NotificationChannelAdapter {
  readonly channel = 'sms' as const

  async deliver(input: { notificationId: string }): Promise<void> {
    logger.info({ notificationId: input.notificationId }, 'SMS channel stub')
    await notificationRepository.updateStatus(input.notificationId, {
      status: 'sent',
      sentAt: new Date(),
      lastError: null,
    })
  }
}

export class PushChannel implements NotificationChannelAdapter {
  readonly channel = 'push' as const

  async deliver(input: { notificationId: string }): Promise<void> {
    logger.info({ notificationId: input.notificationId }, 'Push channel stub')
    await notificationRepository.updateStatus(input.notificationId, {
      status: 'sent',
      sentAt: new Date(),
      lastError: null,
    })
  }
}

export const channelAdapters: Record<NotificationChannel, NotificationChannelAdapter> = {
  in_app: new InAppChannel(),
  email: new EmailChannel(),
  sms: new SmsChannel(),
  push: new PushChannel(),
}
