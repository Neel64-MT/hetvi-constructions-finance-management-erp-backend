import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { userAdminService } from '../services/userAdmin.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { CreateUserBody, ListUsersQuery, UpdateUserBody } from '../validators/user.validator.js'

export const listUsers = asyncHandler(async (req: Request, res: Response) => {
  const data = await userAdminService.list(req.query as unknown as ListUsersQuery)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getUser = asyncHandler(async (req: Request, res: Response) => {
  const data = await userAdminService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createUser = asyncHandler(async (req: Request, res: Response) => {
  const data = await userAdminService.create(req.body as CreateUserBody, req)
  sendSuccess(res, data, 'User created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateUser = asyncHandler(async (req: Request, res: Response) => {
  const data = await userAdminService.update(String(req.params.id), req.body as UpdateUserBody, req)
  sendSuccess(res, data, 'User updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchUserStatus = asyncHandler(async (req: Request, res: Response) => {
  const { isActive } = req.body as { isActive: boolean }
  const data = await userAdminService.setStatus(String(req.params.id), isActive, req)
  sendSuccess(res, data, 'User status updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteUser = asyncHandler(async (req: Request, res: Response) => {
  await userAdminService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'User deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
