import type { Response } from 'express'
import { HTTP_STATUS } from '../../constants/httpStatus.js'
import type { ApiMeta, ApiResponse, FieldValidationError } from '../types/index.js'

function buildMeta(requestId: string): ApiMeta {
  return {
    requestId,
    timestamp: new Date().toISOString(),
  }
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  message = 'OK',
  statusCode: number = HTTP_STATUS.OK,
  requestId = 'unknown',
): Response {
  const body: ApiResponse<T> = {
    success: true,
    message,
    data,
    meta: buildMeta(requestId),
    errors: null,
  }
  return res.status(statusCode).json(body)
}

export function sendError(
  res: Response,
  statusCode: number,
  message: string,
  errors: unknown,
  requestId = 'unknown',
): Response {
  const body: ApiResponse<null> = {
    success: false,
    message,
    data: null,
    meta: buildMeta(requestId),
    errors,
  }
  return res.status(statusCode).json(body)
}

export function formatZodErrors(
  fieldErrors: Record<string, string[] | undefined>,
): FieldValidationError[] {
  const result: FieldValidationError[] = []
  for (const [field, messages] of Object.entries(fieldErrors)) {
    if (messages?.[0]) {
      result.push({ field, message: messages[0] })
    }
  }
  return result
}
