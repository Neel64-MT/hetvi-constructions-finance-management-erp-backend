import { describe, expect, it, beforeEach } from 'vitest'
import request from 'supertest'
import { createApp } from '../../src/app.js'
import { passwordSchema } from '../../src/validators/common.validator.js'
import { escapeCsv } from '../../src/services/common/export/export.service.js'
import { renderTemplate } from '../../src/services/common/notification/notification.service.js'
import { loginProtectionService } from '../../src/services/auth/loginProtection.service.js'
import { tokenService } from '../../src/services/token.service.js'
import { requireTrustedOrigin } from '../../src/middleware/csrfOrigin.middleware.js'
import { AuthorizationError } from '../../src/shared/exceptions/AppError.js'
import { env } from '../../src/config/env.js'

describe('password policy', () => {
  it('rejects short or simple passwords', () => {
    expect(passwordSchema.safeParse('short').success).toBe(false)
    expect(passwordSchema.safeParse('alllowercase1').success).toBe(false)
    expect(passwordSchema.safeParse('ALLUPPERCASE1').success).toBe(false)
    expect(passwordSchema.safeParse('NoDigitsHere').success).toBe(false)
  })

  it('accepts strong passwords', () => {
    expect(passwordSchema.safeParse('Admin123!').success).toBe(true)
    expect(passwordSchema.safeParse('GoodPass1').success).toBe(true)
  })
})

describe('CSV formula escape', () => {
  it('prefixes dangerous leading characters', () => {
    expect(escapeCsv('=1+1')).toBe("'=1+1")
    expect(escapeCsv('+cmd')).toBe("'+cmd")
    expect(escapeCsv('-2+2')).toBe("'-2+2")
    expect(escapeCsv('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(escapeCsv('safe')).toBe('safe')
  })
})

describe('notification template XSS defense', () => {
  it('escapes HTML in interpolated values', () => {
    const out = renderTemplate('Hello {{name}}', { name: '<script>alert(1)</script>' })
    expect(out).toContain('&lt;script&gt;')
    expect(out).not.toContain('<script>')
  })
})

describe('login protection progressive delay', () => {
  it('applies bounded delay', async () => {
    const start = Date.now()
    await loginProtectionService.applyProgressiveDelay(1)
    expect(Date.now() - start).toBeGreaterThanOrEqual(150)
  })
})

describe('JWT algorithms pin', () => {
  it('signs and verifies with tv claim', () => {
    const { token } = tokenService.signAccessToken({
      sub: '00000000-0000-4000-8000-000000000001',
      email: 'a@b.com',
      roles: ['user'],
      tv: 3,
    })
    const payload = tokenService.verifyAccessToken(token)
    expect(payload.tv).toBe(3)
    expect(payload.sub).toBe('00000000-0000-4000-8000-000000000001')
  })
})

describe('CSRF origin middleware', () => {
  it('rejects untrusted Origin', () => {
    let err: unknown
    requireTrustedOrigin(
      {
        get: (h: string) => (h === 'origin' ? 'https://evil.example' : undefined),
      } as never,
      {} as never,
      (e?: unknown) => {
        err = e
      },
    )
    expect(err).toBeInstanceOf(AuthorizationError)
  })

  it('allows refresh without Origin (non-browser)', async () => {
    const app = createApp()
    const res = await request(app).post('/api/v1/auth/refresh').send()
    expect(res.status).not.toBe(403)
  })
})

describe('signup gate', () => {
  const app = createApp()

  it('respects AUTH_SIGNUP_ENABLED when false', async () => {
    if (env.AUTH_SIGNUP_ENABLED) {
      const res = await request(app)
        .post('/api/v1/auth/signup')
        .send({ name: 'T', email: 'bad', password: 'weak' })
      expect(res.status).toBeGreaterThanOrEqual(400)
      return
    }
    const res = await request(app)
      .post('/api/v1/auth/signup')
      .send({ name: 'Test User', email: 'phase11@example.com', password: 'GoodPass1' })
    expect(res.status).toBe(403)
  })
})

describe('auth password validation', () => {
  const app = createApp()

  beforeEach(async () => {
    await loginProtectionService.clearFailures('phase11-lock@example.com')
  })

  it('rejects weak password on signup body', async () => {
    const res = await request(app)
      .post('/api/v1/auth/signup')
      .send({ name: 'Test User', email: 'weak@example.com', password: 'abc' })
    expect(res.status).toBe(422)
  })
})
