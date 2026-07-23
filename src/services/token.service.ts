import jwt from 'jsonwebtoken'
import { randomUUID } from 'node:crypto'
import { env } from '../config/env.js'
import type { RoleCode } from '../constants/permissions.js'
import { ERROR_CODES } from '../constants/errorCodes.js'
import { AuthenticationError } from '../shared/exceptions/AppError.js'
import { parseDurationMs } from '../shared/utils/index.js'

export interface AccessTokenPayload {
  sub: string
  email: string
  roles: RoleCode[]
  jti: string
  /** User.tokenVersion at issuance — mismatch rejects the token. */
  tv: number
}

export class TokenService {
  signAccessToken(
    payload: Omit<AccessTokenPayload, 'jti'>,
  ): { token: string; expiresIn: string; jti: string } {
    const jti = randomUUID()
    const token = jwt.sign(
      { ...payload, jti },
      env.JWT_ACCESS_SECRET,
      {
        expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
        algorithm: 'HS256',
      },
    )
    return { token, expiresIn: env.JWT_ACCESS_EXPIRES_IN, jti }
  }

  verifyAccessToken(token: string): AccessTokenPayload {
    try {
      const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
        issuer: env.JWT_ISSUER,
        audience: env.JWT_AUDIENCE,
        algorithms: ['HS256'],
      })
      if (typeof decoded === 'string' || !decoded.sub) {
        throw new AuthenticationError('Invalid token')
      }
      const tv = typeof decoded.tv === 'number' ? decoded.tv : Number(decoded.tv ?? 0)
      return {
        sub: decoded.sub,
        email: String(decoded.email ?? ''),
        roles: (decoded.roles as RoleCode[]) ?? [],
        jti: String(decoded.jti ?? ''),
        tv: Number.isFinite(tv) ? tv : 0,
      }
    } catch (err) {
      if (err instanceof AuthenticationError) throw err
      throw new AuthenticationError('Invalid or expired access token', ERROR_CODES.AUTH_EXPIRED)
    }
  }

  getAccessTokenTtlMs(): number {
    return parseDurationMs(env.JWT_ACCESS_EXPIRES_IN)
  }
}

export const tokenService = new TokenService()
