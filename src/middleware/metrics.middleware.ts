import type { NextFunction, Request, Response } from 'express'
import { env } from '../config/env.js'
import { recordHttpRequest } from '../services/common/metrics/metricsRegistry.js'

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!env.METRICS_ENABLED) {
    next()
    return
  }
  const start = process.hrtime.bigint()
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6
    const route = req.route?.path
      ? `${req.baseUrl}${req.route.path}`
      : req.path
    recordHttpRequest(req.method, route, res.statusCode, durationMs)
  })
  next()
}
