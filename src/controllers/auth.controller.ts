import type { Request, Response } from 'express'
import { HTTP_STATUS } from '../constants/httpStatus.js'
import { ROLE_CODES } from '../constants/permissions.js'
import { authService } from '../services/auth.service.js'
import { AuthenticationError } from '../shared/exceptions/AppError.js'
import { sendSuccess } from '../shared/responses/apiResponse.js'
import type { AuthUserResponse } from '../shared/types/index.js'
import {
  clearRefreshTokenCookie,
  getRefreshTokenFromRequest,
  setRefreshTokenCookie,
} from '../shared/utils/cookies.js'
import { asyncHandler, getRequestId } from '../shared/utils/index.js'
import type {
  ForgotPasswordBody,
  LoginBody,
  ResetPasswordBody,
  SignupBody,
  UpdateMeBody,
} from '../validators/auth.validator.js'

function toPublicUser(user: AuthUserResponse): AuthUserResponse {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    roles: user.roles,
    permissions: user.permissions,
  }
}

export const login = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as LoginBody
  const result = await authService.login(body, req)
  setRefreshTokenCookie(res, result.refreshToken, result.refreshTokenExpiresAt)
  sendSuccess(
    res,
    {
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      user: toPublicUser(result.user),
    },
    'Login successful',
    HTTP_STATUS.OK,
    getRequestId(req),
  )
})

export const signup = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as SignupBody
  const result = await authService.signup(body, req)
  setRefreshTokenCookie(res, result.refreshToken, result.refreshTokenExpiresAt)
  sendSuccess(
    res,
    {
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      user: toPublicUser(result.user),
    },
    'Signup successful',
    HTTP_STATUS.CREATED,
    getRequestId(req),
  )
})

export const refresh = asyncHandler(async (req: Request, res: Response) => {
  const raw = getRefreshTokenFromRequest(req)
  if (!raw) {
    throw new AuthenticationError('Refresh token missing')
  }
  const result = await authService.refresh(raw, req)
  setRefreshTokenCookie(res, result.refreshToken, result.refreshTokenExpiresAt)
  sendSuccess(
    res,
    {
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      user: toPublicUser(result.user),
    },
    'Token refreshed',
    HTTP_STATUS.OK,
    getRequestId(req),
  )
})

export const logout = asyncHandler(async (req: Request, res: Response) => {
  const raw = getRefreshTokenFromRequest(req)
  await authService.logout(raw, req, req.user?.id)
  clearRefreshTokenCookie(res)
  sendSuccess(res, null, 'Logged out', HTTP_STATUS.OK, getRequestId(req))
})

export const logoutAll = asyncHandler(async (req: Request, res: Response) => {
  await authService.logoutAll(req.user!.id, req)
  clearRefreshTokenCookie(res)
  sendSuccess(res, null, 'Logged out from all devices', HTTP_STATUS.OK, getRequestId(req))
})

export const me = asyncHandler(async (req: Request, res: Response) => {
  const user = await authService.getMe(req.user!.id)
  sendSuccess(res, toPublicUser(user), 'OK', HTTP_STATUS.OK, getRequestId(req))
})

export const updateMe = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as UpdateMeBody
  const user = await authService.updateMe(req.user!.id, body, req)
  sendSuccess(res, toPublicUser(user), 'Profile updated', HTTP_STATUS.OK, getRequestId(req))
})

export const forgotPassword = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as ForgotPasswordBody
  const result = await authService.forgotPassword(body, req)
  sendSuccess(res, result, result.message, HTTP_STATUS.OK, getRequestId(req))
})

export const resetPassword = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as ResetPasswordBody
  await authService.resetPassword(body, req)
  sendSuccess(res, null, 'Password reset successful', HTTP_STATUS.OK, getRequestId(req))
})

export const adminPing = asyncHandler(async (req: Request, res: Response) => {
  sendSuccess(
    res,
    { ok: true, role: ROLE_CODES.ADMIN },
    'Admin access granted',
    HTTP_STATUS.OK,
    getRequestId(req),
  )
})
