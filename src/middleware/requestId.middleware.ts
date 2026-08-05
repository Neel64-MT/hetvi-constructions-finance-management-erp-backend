import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'

export function requestIdMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id')
  req.requestId = incoming && incoming.length <= 64 ? incoming : randomUUID()
  next()
}
