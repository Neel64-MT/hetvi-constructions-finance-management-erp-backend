import type { NotificationChannel, NotificationStatus, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export class NotificationRepository {
  create(data: {
    userId: string
    channel: NotificationChannel
    templateKey?: string
    title: string
    body: string
    payload?: Prisma.InputJsonValue
    status?: NotificationStatus
    scheduledAt?: Date
  }) {
    return prisma.notification.create({
      data: {
        userId: data.userId,
        channel: data.channel,
        templateKey: data.templateKey,
        title: data.title,
        body: data.body,
        payload: data.payload ?? {},
        status: data.status ?? 'pending',
        scheduledAt: data.scheduledAt,
      },
    })
  }

  findById(id: string) {
    return prisma.notification.findUnique({ where: { id } })
  }

  findByIdForUser(id: string, userId: string) {
    return prisma.notification.findFirst({ where: { id, userId } })
  }

  updateStatus(
    id: string,
    data: {
      status: NotificationStatus
      attempts?: number
      lastError?: string | null
      sentAt?: Date | null
      readAt?: Date | null
    },
  ) {
    return prisma.notification.update({
      where: { id },
      data,
    })
  }

  list(
    where: Prisma.NotificationWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.NotificationOrderByWithRelationInput,
  ) {
    return prisma.$transaction([
      prisma.notification.findMany({ where, skip, take, orderBy }),
      prisma.notification.count({ where }),
    ])
  }

  countUnread(userId: string) {
    return prisma.notification.count({
      where: {
        userId,
        status: { not: 'read' },
        readAt: null,
      },
    })
  }

  markAllReadForUser(userId: string) {
    return prisma.notification.updateMany({
      where: {
        userId,
        status: { not: 'read' },
        readAt: null,
      },
      data: {
        status: 'read',
        readAt: new Date(),
      },
    })
  }

  findTemplateByKey(key: string) {
    return prisma.notificationTemplate.findUnique({ where: { key } })
  }

  listTemplates() {
    return prisma.notificationTemplate.findMany({ orderBy: { key: 'asc' } })
  }

  upsertTemplate(data: {
    key: string
    channel: NotificationChannel
    subject?: string
    bodyTemplate: string
  }) {
    return prisma.notificationTemplate.upsert({
      where: { key: data.key },
      create: data,
      update: {
        channel: data.channel,
        subject: data.subject,
        bodyTemplate: data.bodyTemplate,
      },
    })
  }
}

export const notificationRepository = new NotificationRepository()
