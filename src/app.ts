import express from 'express'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import helmet from 'helmet'
import hpp from 'hpp'
import { corsOptions } from './config/cors.js'
import { env, isSecureAppEnv } from './config/env.js'
import apiRoutes from './routes/index.js'
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js'
import { globalRateLimiter } from './middleware/rateLimit.middleware.js'
import { metricsMiddleware } from './middleware/metrics.middleware.js'
import { requestIdMiddleware } from './middleware/requestId.middleware.js'
import { requestLoggerMiddleware } from './middleware/requestLogger.middleware.js'

export function createApp(): express.Application {
  const app = express()

  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1)
  }

  app.use(requestIdMiddleware)
  app.use(requestLoggerMiddleware)
  app.use(metricsMiddleware)
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      hsts: isSecureAppEnv()
        ? { maxAge: 31536000, includeSubDomains: true, preload: false }
        : false,
    }),
  )
  app.use((_req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    )
    next()
  })
  app.use(cors(corsOptions))
  app.use(hpp())
  app.use(globalRateLimiter)
  app.use(express.json({ limit: env.JSON_BODY_LIMIT }))
  app.use(cookieParser())

  app.use(env.API_PREFIX, apiRoutes)

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
