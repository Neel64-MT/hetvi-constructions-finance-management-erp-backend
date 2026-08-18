import type { NextFunction, Request, Response } from 'express'
import type { ZodSchema } from 'zod'
import { ValidationAppError } from '../shared/exceptions/AppError.js'
import { formatZodErrors } from '../shared/responses/apiResponse.js'

type ValidationSchemas = {
  body?: ZodSchema
  query?: ZodSchema
  params?: ZodSchema
}

export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.body) {
        const parsed = schemas.body.safeParse(req.body)
        if (!parsed.success) {
          throw new ValidationAppError('Validation failed', formatZodErrors(parsed.error.flatten().fieldErrors))
        }
        req.body = parsed.data
      }
      if (schemas.query) {
        const parsed = schemas.query.safeParse(req.query)
        if (!parsed.success) {
          throw new ValidationAppError('Validation failed', formatZodErrors(parsed.error.flatten().fieldErrors))
        }
        req.query = parsed.data as typeof req.query
      }
      if (schemas.params) {
        const parsed = schemas.params.safeParse(req.params)
        if (!parsed.success) {
          throw new ValidationAppError('Validation failed', formatZodErrors(parsed.error.flatten().fieldErrors))
        }
        req.params = parsed.data as typeof req.params
      }
      next()
    } catch (err) {
      next(err)
    }
  }
}
