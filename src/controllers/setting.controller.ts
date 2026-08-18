import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import type { SettingsKey } from '../constants/settingsKeys.js'
import { settingService } from '../services/setting.service.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { PatchSettingsBody } from '../validators/setting.validator.js'

export const getSettings = asyncHandler(async (req: Request, res: Response) => {
  const data = await settingService.getAll()
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const getSettingByKey = asyncHandler(async (req: Request, res: Response) => {
  const data = await settingService.getByKey(String(req.params.key) as SettingsKey)
  sendSuccess(res, data, 'OK', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchSettings = asyncHandler(async (req: Request, res: Response) => {
  const data = await settingService.patchSections(req.body as PatchSettingsBody, req)
  sendSuccess(res, data, 'Settings updated', HTTP_STATUS.OK, String(getRequestId(req)))
})

export const patchSettingByKey = asyncHandler(async (req: Request, res: Response) => {
  const data = await settingService.patchKey(String(req.params.key) as SettingsKey, req.body, req)
  sendSuccess(res, data, 'Setting updated', HTTP_STATUS.OK, String(getRequestId(req)))
})
