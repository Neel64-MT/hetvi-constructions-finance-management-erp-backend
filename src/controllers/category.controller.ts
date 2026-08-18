import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { categoryService } from '../services/category.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { CreateCategoryBody, ListCategoriesQuery, UpdateCategoryBody } from '../validators/category.validator.js'

export const listCategories = asyncHandler(async (req: Request, res: Response) => {
  const data = await categoryService.list(req.query as unknown as ListCategoriesQuery)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getCategory = asyncHandler(async (req: Request, res: Response) => {
  const data = await categoryService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createCategory = asyncHandler(async (req: Request, res: Response) => {
  const data = await categoryService.create(req.body as CreateCategoryBody, req)
  sendSuccess(res, data, 'Category created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateCategory = asyncHandler(async (req: Request, res: Response) => {
  const data = await categoryService.update(String(req.params.id), req.body as UpdateCategoryBody, req)
  sendSuccess(res, data, 'Category updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchCategoryStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body as { status: 'active' | 'inactive' }
  const data = await categoryService.setStatus(String(req.params.id), status, req)
  sendSuccess(res, data, 'Category status updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteCategory = asyncHandler(async (req: Request, res: Response) => {
  await categoryService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Category deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
