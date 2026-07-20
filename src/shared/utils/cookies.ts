import type { Request, Response } from 'express'
import { env } from '../../config/env.js'
import { addDurationMs } from './index.js'

export function setRefreshTokenCookie(res: Response, rawToken: string, expiresAt?: Date): void {
  const expires = expiresAt ?? addDurationMs(env.REFRESH_TOKEN_EXPIRES_IN)
  res.cookie(env.REFRESH_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    expires,
    path: '/api/v1/auth',
  })
}

export function clearRefreshTokenCookie(res: Response): void {
  res.clearCookie(env.REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/v1/auth',
  })
}

export function getRefreshTokenFromRequest(req: Request): string | undefined {
  const cookieToken = req.cookies?.[env.REFRESH_COOKIE_NAME]
  return typeof cookieToken === 'string' && cookieToken.length > 0 ? cookieToken : undefined
}
