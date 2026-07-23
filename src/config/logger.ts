import pino from 'pino'
import { env, isSecureAppEnv } from './env.js'

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.cookies',
      'req.cookies.finerp_refresh',
      'password',
      'passwordHash',
      'accessToken',
      'refreshToken',
      'token',
      'devToken',
      'body.password',
      'body.confirmPassword',
      'body.newPassword',
      'body.token',
      'body.accessToken',
      'body.refreshToken',
      'body.devToken',
      '*.password',
      '*.passwordHash',
      '*.accessToken',
      '*.refreshToken',
      '*.token',
      '*.devToken',
    ],
    remove: true,
  },
  transport:
    env.LOG_PRETTY && !isSecureAppEnv()
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard' } }
      : undefined,
})
