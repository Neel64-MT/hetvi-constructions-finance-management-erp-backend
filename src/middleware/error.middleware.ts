import type { NextFunction, Request, Response } from 'express'
import { Prisma } from '@prisma/client'
import { logger } from '../config/logger.js'
import { ERROR_CODES } from '../constants/errorCodes.js'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { userFacingErrorMessage } from '../shared/errors/userFacingMessage.js'
import { AppError } from '../shared/exceptions/AppError.js'
import { sendError } from '../shared/responses/apiResponse.js'
import { getRequestId } from '../shared/utils/index.js'

export function notFoundHandler(req: Request, res: Response): void {
  sendError(
    res,
    HTTP_STATUS.NOT_FOUND,
    'Route not found',
    { code: ERROR_CODES.NOT_FOUND, path: req.originalUrl },
    getRequestId(req),
  )
}

/** Must accept 4 args so Express registers this as error middleware. */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = getRequestId(req)

  if (err instanceof AppError) {
    if (!err.isOperational) {
      logger.error({ err, requestId }, 'Non-operational application error')
    }
    const errors =
      err.code === ERROR_CODES.VALIDATION_FAILED
        ? err.details
        : { code: err.code, ...(err.details !== undefined ? { details: err.details } : {}) }
    sendError(res, err.statusCode, err.message, errors, requestId)
    return
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    logger.error({ err, code: err.code, requestId }, 'Database error')
    const message = userFacingErrorMessage(err, 'Database operation failed')
    if (err.code === 'P2002') {
      sendError(res, HTTP_STATUS.CONFLICT, message, { code: ERROR_CODES.CONFLICT }, requestId)
      return
    }
    if (err.code === 'P2025') {
      sendError(res, HTTP_STATUS.NOT_FOUND, message, { code: ERROR_CODES.NOT_FOUND }, requestId)
      return
    }
    if (err.code === 'P2003') {
      sendError(res, HTTP_STATUS.BAD_REQUEST, message, { code: ERROR_CODES.VALIDATION_FAILED }, requestId)
      return
    }
    sendError(
      res,
      HTTP_STATUS.SERVICE_UNAVAILABLE,
      message,
      { code: ERROR_CODES.DATABASE_ERROR },
      requestId,
    )
    return
  }

  logger.error({ err, requestId }, 'Unexpected error')
  sendError(
    res,
    HTTP_STATUS.INTERNAL_SERVER_ERROR,
    'Internal server error',
    { code: ERROR_CODES.INTERNAL_ERROR },
    requestId,
  )
}
