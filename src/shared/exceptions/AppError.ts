import { ERROR_CODES, type ErrorCode } from '../../constants/errorCodes.js'

export class AppError extends Error {
  readonly statusCode: number
  readonly code: ErrorCode
  readonly details?: unknown
  readonly isOperational: boolean

  constructor(
    message: string,
    statusCode: number,
    code: ErrorCode = ERROR_CODES.BUSINESS_RULE,
    details?: unknown,
    isOperational = true,
  ) {
    super(message)
    this.name = this.constructor.name
    this.statusCode = statusCode
    this.code = code
    this.details = details
    this.isOperational = isOperational
    Error.captureStackTrace?.(this, this.constructor)
  }
}

export class ValidationAppError extends AppError {
  constructor(message: string, details: unknown) {
    super(message, 422, ERROR_CODES.VALIDATION_FAILED, details)
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'Authentication required', code: ErrorCode = ERROR_CODES.AUTH_INVALID) {
    super(message, 401, code)
  }
}

export class AuthorizationError extends AppError {
  constructor(message = 'Forbidden') {
    super(message, 403, ERROR_CODES.FORBIDDEN)
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, 404, ERROR_CODES.NOT_FOUND)
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflict', details?: unknown) {
    super(message, 409, ERROR_CODES.CONFLICT, details)
  }
}
