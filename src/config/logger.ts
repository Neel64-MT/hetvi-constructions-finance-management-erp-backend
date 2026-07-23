import pino from 'pino'
import { env, isSecureAppEnv } from './env.js'

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'passwordHash',
      'body.password',
      'body.confirmPassword',
      'body.newPassword',
    ],
    remove: true,
  },
  transport:
    env.LOG_PRETTY && !isSecureAppEnv()
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard' } }
      : undefined,
})
