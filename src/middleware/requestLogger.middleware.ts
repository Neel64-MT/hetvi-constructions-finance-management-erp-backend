import pinoHttp from 'pino-http'
import type { Request } from 'express'
import { logger } from '../config/logger.js'
import { env } from '../config/env.js'

export const requestLoggerMiddleware = pinoHttp({
  logger,
  genReqId: (req) => {
    const r = req as Request
    return r.requestId ?? req.id
  },
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return 'error'
    if (res.statusCode >= 400) return 'warn'
    return 'info'
  },
  customProps: (req) => {
    const r = req as Request
    return {
      requestId: r.requestId,
      userId: r.user?.id,
    }
  },
  serializers: {
    req(req) {
      return {
        id: req.id,
        method: req.method,
        url: req.url,
      }
    },
    res(res) {
      return {
        statusCode: res.statusCode,
      }
    },
  },
  autoLogging: env.NODE_ENV !== 'test',
})
