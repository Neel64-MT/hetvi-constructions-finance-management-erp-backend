import { createHash, randomBytes } from 'node:crypto'
import type { NextFunction, Request, Response, RequestHandler } from 'express'
import { randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function generateOpaqueToken(byteLength = env.REFRESH_TOKEN_BYTES): string {
  return randomBytes(byteLength).toString('base64url')
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next)
  }
}

export function getRequestId(req: Request): string {
  return req.requestId ?? randomUUID()
}

export function getClientIp(req: Request): string | undefined {
  return req.ip || req.socket.remoteAddress || undefined
}

const MS_UNITS: Record<string, number> = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
}

/** Parses duration strings like `15m`, `7d` into milliseconds. */
export function parseDurationMs(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value.trim())
  if (!match) {
    throw new Error(`Invalid duration format: ${value}`)
  }
  const amount = Number(match[1])
  const unit = match[2] as keyof typeof MS_UNITS
  return amount * MS_UNITS[unit]
}

export function addDurationMs(value: string, from = new Date()): Date {
  return new Date(from.getTime() + parseDurationMs(value))
}

export function pickDisplayRole(roleCodes: string[]): string {
  if (roleCodes.includes('admin')) return 'admin'
  if (roleCodes.includes('user')) return 'user'
  return roleCodes[0] ?? 'user'
}
