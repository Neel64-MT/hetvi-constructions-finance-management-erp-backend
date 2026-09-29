import type { AuthUserPayload } from './index.js'

declare global {
  namespace Express {
    interface Request {
      requestId?: string
      user?: AuthUserPayload
    }
  }
}

export {}
