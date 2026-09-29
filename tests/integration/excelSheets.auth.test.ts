import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../../src/app.js'

describe('excel sheets authentication', () => {
  const app = createApp()
  const id = '00000000-0000-4000-8000-000000000001'

  it.each([
    ['get', '/api/v1/excel-sheets'],
    ['post', '/api/v1/excel-sheets'],
    ['get', `/api/v1/excel-sheets/${id}`],
    ['patch', `/api/v1/excel-sheets/${id}/sheets/${id}/cells`],
    ['get', `/api/v1/excel-sheets/${id}/export`],
    ['post', '/api/v1/excel-sheets/import'],
  ] as const)('rejects %s %s without a token', async (method, path) => {
    const res = await request(app)[method](path)
    expect(res.status).toBe(401)
    expect(res.body.success).toBe(false)
  })

  it('rejects a forged token', async () => {
    const res = await request(app).get('/api/v1/excel-sheets').set('Authorization', 'Bearer not.a.jwt')
    expect(res.status).toBe(401)
  })
})
