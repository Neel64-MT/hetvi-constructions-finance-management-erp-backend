import { describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../../src/app.js'

describe('auth validation', () => {
  const app = createApp()

  it('rejects login with invalid body', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'not-an-email' })
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(res.body.success).toBe(false)
  })

  it('rejects protected route without token', async () => {
    const res = await request(app).get('/api/v1/lookups')
    expect(res.status).toBe(401)
  })
})
