import type { Request, Response } from 'express'
import { prisma } from '../database/prisma.client.js'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'

export const healthCheck = asyncHandler(async (_req: Request, res: Response) => {
  let database: 'up' | 'down' = 'down'
  try {
    await prisma.$queryRaw`SELECT 1`
    database = 'up'
  } catch {
    database = 'down'
  }

  const status = database === 'up' ? HTTP_STATUS.OK : HTTP_STATUS.SERVICE_UNAVAILABLE
  sendSuccess(
    res,
    {
      status: database === 'up' ? 'ok' : 'degraded',
      database,
    },
    database === 'up' ? 'Service healthy' : 'Service degraded',
    status,
    getRequestId(_req),
  )
})
