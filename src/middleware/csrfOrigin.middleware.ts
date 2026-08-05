import type { NextFunction, Request, Response } from 'express'
import { getCorsOrigins } from '../config/env.js'
import { AuthorizationError } from '../shared/exceptions/AppError.js'

/**
 * Defense-in-depth for cookie-authenticated auth endpoints (refresh/logout).
 * Allows missing Origin (non-browser clients). Rejects browser requests whose
 * Origin/Referer is not in the CORS allowlist.
 */
export function requireTrustedOrigin(req: Request, _res: Response, next: NextFunction): void {
  const origin = req.get('origin')
  const referer = req.get('referer')
  const allowed = getCorsOrigins()

  if (!origin && !referer) {
    next()
    return
  }

  if (origin) {
    if (allowed.includes(origin)) {
      next()
      return
    }
    next(new AuthorizationError('Untrusted origin'))
    return
  }

  try {
    const refOrigin = new URL(referer!).origin
    if (allowed.includes(refOrigin)) {
      next()
      return
    }
  } catch {
    // invalid referer
  }
  next(new AuthorizationError('Untrusted origin'))
}
