import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { subCategoryService } from '../services/subCategory.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type {
  CreateSubCategoryBody,
  ListSubCategoriesQuery,
  UpdateSubCategoryBody,
} from '../validators/subCategory.validator.js'

export const listSubCategories = asyncHandler(async (req: Request, res: Response) => {
  const data = await subCategoryService.list(req.query as unknown as ListSubCategoriesQuery)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getSubCategory = asyncHandler(async (req: Request, res: Response) => {
  const data = await subCategoryService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createSubCategory = asyncHandler(async (req: Request, res: Response) => {
  const data = await subCategoryService.create(req.body as CreateSubCategoryBody, req)
  sendSuccess(res, data, 'Sub category created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateSubCategory = asyncHandler(async (req: Request, res: Response) => {
  const data = await subCategoryService.update(String(req.params.id), req.body as UpdateSubCategoryBody, req)
  sendSuccess(res, data, 'Sub category updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchSubCategoryStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.body as { status: 'active' | 'inactive' }
  const data = await subCategoryService.setStatus(String(req.params.id), status, req)
  sendSuccess(res, data, 'Sub category status updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteSubCategory = asyncHandler(async (req: Request, res: Response) => {
  await subCategoryService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Sub category deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
