import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import {
  activityQueryService,
  auditQueryService,
} from '../services/common/audit/auditQuery.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  ListActivityLogsQuery,
  ListAuditLogsQuery,
} from '../validators/commonFeatures.validator.js'

export const listAuditLogs = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListAuditLogsQuery
  const data = await auditQueryService.list({
    page: query.page,
    limit: query.limit,
    search: query.search,
    actorUserId: query.actorUserId as string | undefined,
    action: query.action as string | undefined,
    resourceType: query.resourceType as string | undefined,
    resourceId: query.resourceId as string | undefined,
    fromDate: query.fromDate as string | undefined,
    toDate: query.toDate as string | undefined,
    sortBy: query.sortBy as 'createdAt' | 'action' | undefined,
    sortOrder: query.sortOrder,
  })
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const listActivityLogs = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListActivityLogsQuery
  const data = await activityQueryService.list({
    page: query.page,
    limit: query.limit,
    search: query.search,
    category: query.category as 'user' | 'api' | 'system' | undefined,
    actorUserId: query.actorUserId as string | undefined,
    action: query.action as string | undefined,
    module: query.module as string | undefined,
    fromDate: query.fromDate as string | undefined,
    toDate: query.toDate as string | undefined,
    sortBy: query.sortBy as 'createdAt' | 'action' | undefined,
    sortOrder: query.sortOrder,
  })
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})
