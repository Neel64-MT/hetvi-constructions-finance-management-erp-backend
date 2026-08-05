import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { roleService } from '../services/role.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { CreateRoleBody, ListRolesQuery, UpdateRoleBody } from '../validators/role.validator.js'

export const listRoles = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListRolesQuery
  const data = await roleService.list(query)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getRole = asyncHandler(async (req: Request, res: Response) => {
  const data = await roleService.getById(String(req.params.id))
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const createRole = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateRoleBody
  const data = await roleService.create(body, req)
  sendSuccess(res, data, 'Role created', HTTP_STATUS.CREATED, String(getRequestId(req)))
})

export const updateRole = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateRoleBody
  const data = await roleService.update(String(req.params.id), body, req)
  sendSuccess(res, data, 'Role updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchRoleStatus = asyncHandler(async (req: Request, res: Response) => {
  const { isActive } = req.body as { isActive: boolean }
  const data = await roleService.setStatus(String(req.params.id), isActive, req)
  sendSuccess(res, data, 'Role status updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const deleteRole = asyncHandler(async (req: Request, res: Response) => {
  await roleService.remove(String(req.params.id), req)
  sendSuccess(res, null, 'Role deleted', HTTP_STATUS.OK, String(getRequestId(req)))
})
