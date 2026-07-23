import type { Request, Response } from 'express'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { env } from '../config/env.js'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { prisma } from '../database/prisma.client.js'
import { localStorageProvider } from '../services/common/storage/localStorageProvider.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'

const startedAt = Date.now()

function readAppVersion(): string {
  try {
    const pkg = JSON.parse(
      readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'),
    ) as { version?: string }
    return pkg.version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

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
      version: readAppVersion(),
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
    },
    database === 'up' ? 'Service healthy' : 'Service degraded',
    status,
    getRequestId(_req),
  )
})

export const diagnostics = asyncHandler(async (req: Request, res: Response) => {
  let database: 'up' | 'down' = 'down'
  try {
    await prisma.$queryRaw`SELECT 1`
    database = 'up'
  } catch {
    database = 'down'
  }

  const mem = process.memoryUsage()
  sendSuccess(
    res,
    {
      status: database === 'up' ? 'ok' : 'degraded',
      database,
      version: readAppVersion(),
      nodeVersion: process.version,
      platform: process.platform,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      environment: {
        NODE_ENV: env.NODE_ENV,
        APP_NAME: env.APP_NAME,
        API_PREFIX: env.API_PREFIX,
        EMAIL_ENABLED: Boolean(env.EMAIL_ENABLED),
        UPLOAD_MAX_BYTES: env.UPLOAD_MAX_BYTES,
        UPLOAD_DIR_CONFIGURED: Boolean(env.UPLOAD_DIR),
        UPLOAD_ROOT: localStorageProvider.getRoot(),
      },
      memory: {
        rss: mem.rss,
        heapUsed: mem.heapUsed,
        heapTotal: mem.heapTotal,
      },
      timestamp: new Date().toISOString(),
    },
    'Diagnostics',
    HTTP_STATUS.OK,
    String(getRequestId(req)),
  )
})
