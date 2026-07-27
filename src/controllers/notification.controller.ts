import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { notificationService } from '../services/common/notification/notification.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  ListNotificationsQuery,
  SendNotificationBody,
} from '../validators/commonFeatures.validator.js'
import { AuthenticationError } from '../shared/exceptions/AppError.js'

export const listNotifications = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user?.id) throw new AuthenticationError()
  const query = req.query as unknown as ListNotificationsQuery
  const data = await notificationService.listForUser(req.user.id, {
    page: query.page,
    limit: query.limit,
    status: query.status as string | undefined,
    channel: query.channel as string | undefined,
  })
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const markNotificationRead = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user?.id) throw new AuthenticationError()
  const data = await notificationService.markRead(String(req.params.id), req.user.id)
  sendSuccess(res, data, 'Notification marked as read', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const markAllNotificationsRead = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user?.id) throw new AuthenticationError()
  const data = await notificationService.markAllRead(req.user.id)
  sendSuccess(res, data, 'All notifications marked as read', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const sendNotification = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as SendNotificationBody
  const data = await notificationService.enqueue({
    userId: body.userId,
    channel: body.channel,
    templateKey: body.templateKey,
    title: body.title,
    body: body.body,
    data: body.data as Record<string, unknown> | undefined,
    payload: body.payload as Record<string, unknown> | undefined,
    req,
  })
  sendSuccess(res, data, 'Notification queued', HTTP_STATUS.ACCEPTED, String(getRequestId(req)))
})

export const listNotificationTemplates = asyncHandler(async (req: Request, res: Response) => {
  const data = await notificationService.listTemplates()
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const unreadNotificationCount = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user?.id) throw new AuthenticationError()
  const data = await notificationService.unreadCount(req.user.id)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})
