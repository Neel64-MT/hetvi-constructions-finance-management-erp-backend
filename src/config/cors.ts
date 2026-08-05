import cors from 'cors'
import { getCorsOrigins } from './env.js'

export const corsOptions: cors.CorsOptions = {
  origin(origin, callback) {
    const allowed = getCorsOrigins()
    if (!origin || allowed.includes(origin)) {
      callback(null, true)
      return
    }
    callback(new Error('Not allowed by CORS'))
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
}
