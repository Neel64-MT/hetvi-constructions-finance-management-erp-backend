import type { Prisma } from '@prisma/client'
import type { Request } from 'express'
import { env } from '../config/env.js'
import { logger } from '../config/logger.js'
import type { RoleCode } from '../constants/permissions.js'
import { AuditAction } from '../enums/auditAction.enum.js'
import { auditLogRepository } from '../repositories/auditLog.repository.js'
import { passwordResetTokenRepository } from '../repositories/passwordResetToken.repository.js'
import { refreshTokenRepository } from '../repositories/refreshToken.repository.js'
import { roleRepository } from '../repositories/role.repository.js'
import type { UserWithRoles } from '../repositories/user.repository.js'
import { userRepository } from '../repositories/user.repository.js'
import {
  AuthenticationError,
  AuthorizationError,
  ConflictError,
  NotFoundError,
} from '../shared/exceptions/AppError.js'
import type { AuthUserResponse } from '../shared/types/index.js'
import {
  addDurationMs,
  generateOpaqueToken,
  getClientIp,
  normalizeEmail,
  pickDisplayRole,
} from '../shared/utils/index.js'
import type { ForgotPasswordBody, LoginBody, ResetPasswordBody, SignupBody, UpdateMeBody } from '../validators/auth.validator.js'
import { loginProtectionService } from './auth/loginProtection.service.js'
import { passwordService } from './password.service.js'
import { permissionService } from './permission.service.js'
import { tokenService } from './token.service.js'
import { invalidateUserSession } from './common/cache/index.js'

/** Precomputed Argon2id hash used only to equalize login timing when the user is missing/inactive. */
const DUMMY_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$gqgJscUcxVXSErIpjKfLVQ$M7QQgfyefaHaHZY071LUcgG+HRSHNJqfveu+FxwVnIw'

export interface AuthTokensResult {
  accessToken: string
  expiresIn: string
  refreshToken: string
  refreshTokenExpiresAt: Date
  user: AuthUserResponse
}

export class AuthService {
  private mapUserResponse(user: UserWithRoles, permissions: string[]): AuthUserResponse {
    const roles = user.userRoles.map((ur) => ur.role.code as RoleCode)
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: pickDisplayRole(roles),
      roles,
      permissions,
    }
  }

  private getRoleCodes(user: UserWithRoles): RoleCode[] {
    return user.userRoles.map((ur) => ur.role.code as RoleCode)
  }

  private refreshExpiresIn(rememberMe: boolean): string {
    return rememberMe ? env.REFRESH_TOKEN_REMEMBER_EXPIRES_IN : env.REFRESH_TOKEN_EXPIRES_IN
  }

  async login(body: LoginBody, req: Request): Promise<AuthTokensResult> {
    const email = normalizeEmail(body.email)

    const lock = await loginProtectionService.checkLockout(email)
    if (lock.locked) {
      await this.logAuth(AuditAction.AUTH_ACCOUNT_LOCKED, undefined, req, {
        email,
        remainingMs: lock.remainingMs,
      })
      throw new AuthenticationError('Account temporarily locked. Try again later.')
    }

    const user = await userRepository.findByEmail(email)

    if (!user || !user.isActive) {
      await passwordService.verify(DUMMY_PASSWORD_HASH, body.password).catch(() => false)
      const failures = await loginProtectionService.recordFailure(email)
      await loginProtectionService.applyProgressiveDelay(failures)
      await this.logAuth(AuditAction.AUTH_LOGIN_FAILED, undefined, req, { email })
      throw new AuthenticationError('Incorrect Email Id or Password')
    }

    const valid = await passwordService.verify(user.passwordHash, body.password)
    if (!valid) {
      const failures = await loginProtectionService.recordFailure(email)
      await loginProtectionService.applyProgressiveDelay(failures)
      await this.logAuth(AuditAction.AUTH_LOGIN_FAILED, user.id, req, { email })
      if (failures >= env.LOGIN_MAX_FAILURES) {
        await this.logAuth(AuditAction.AUTH_ACCOUNT_LOCKED, user.id, req, { email })
      }
      throw new AuthenticationError('Incorrect Email Id or Password')
    }

    await loginProtectionService.clearFailures(email)
    await userRepository.updateLastLogin(user.id)
    await this.logAuth(AuditAction.AUTH_LOGIN, user.id, req)
    return this.issueTokens(user, req, body.rememberMe)
  }

  async signup(body: SignupBody, req: Request): Promise<AuthTokensResult> {
    if (!env.AUTH_SIGNUP_ENABLED) {
      throw new AuthorizationError('Public signup is disabled')
    }

    const email = normalizeEmail(body.email)
    const existing = await userRepository.findByEmail(email)
    if (existing) {
      throw new ConflictError('An account with this email already exists')
    }

    const userRole = await roleRepository.getDefaultUserRole()
    if (!userRole) {
      throw new NotFoundError('Default user role is not configured')
    }

    const passwordHash = await passwordService.hash(body.password)
    const user = await userRepository.createUser({
      email,
      name: body.name.trim(),
      passwordHash,
      roleId: userRole.id,
    })

    await this.logAuth(AuditAction.AUTH_SIGNUP, user.id, req)
    return this.issueTokens(user, req, false)
  }

  async refresh(rawRefreshToken: string, req: Request): Promise<AuthTokensResult> {
    const anyStored = await refreshTokenRepository.findByRawToken(rawRefreshToken)

    // Concurrent refresh (React Strict Mode / multi-tab): the presented token was
    // just rotated by a parallel request. Follow the replacement within a short
    // grace window instead of treating it as token theft.
    if (anyStored?.revokedAt && anyStored.replacedByTokenId) {
      const replacement = await refreshTokenRepository.findById(anyStored.replacedByTokenId)
      const graceMs = 60_000
      const freshEnough =
        replacement != null &&
        replacement.revokedAt == null &&
        replacement.expiresAt > new Date() &&
        Date.now() - replacement.createdAt.getTime() < graceMs

      if (freshEnough && replacement) {
        return this.rotateRefreshToken(replacement, req)
      }

      await refreshTokenRepository.revokeAllForUser(anyStored.userId)
      await userRepository.bumpTokenVersion(anyStored.userId)
      await invalidateUserSession(anyStored.userId)
      await this.logAuth(AuditAction.AUTH_REFRESH_REUSE, anyStored.userId, req, {
        tokenId: anyStored.id,
      })
      throw new AuthenticationError('Invalid refresh token')
    }

    const stored = anyStored && !anyStored.revokedAt && anyStored.expiresAt > new Date() ? anyStored : null
    if (!stored || !stored.user.isActive || stored.user.deletedAt) {
      throw new AuthenticationError('Invalid refresh token')
    }

    return this.rotateRefreshToken(stored, req)
  }

  private async rotateRefreshToken(
    stored: NonNullable<Awaited<ReturnType<typeof refreshTokenRepository.findByRawToken>>>,
    req: Request,
  ): Promise<AuthTokensResult> {
    const rememberMe = stored.rememberMe
    const expiresAt = addDurationMs(this.refreshExpiresIn(rememberMe))
    const newRaw = generateOpaqueToken()
    const newRecord = await refreshTokenRepository.create({
      userId: stored.userId,
      rawToken: newRaw,
      expiresAt,
      rememberMe,
      ipAddress: getClientIp(req),
      userAgent: req.get('user-agent') ?? undefined,
    })

    await refreshTokenRepository.revokeById(stored.id, newRecord.id)

    const roleCodes = this.getRoleCodes(stored.user as UserWithRoles)
    const permissions = await permissionService.getPermissionsForRoles(roleCodes)
    const access = tokenService.signAccessToken({
      sub: stored.user.id,
      email: stored.user.email,
      roles: roleCodes,
      tv: stored.user.tokenVersion,
    })

    const user = this.mapUserResponse(stored.user as UserWithRoles, permissions)
    return {
      accessToken: access.token,
      expiresIn: access.expiresIn,
      refreshToken: newRaw,
      refreshTokenExpiresAt: expiresAt,
      user,
    }
  }

  async logout(rawRefreshToken: string | undefined, req: Request, userId?: string): Promise<void> {
    if (rawRefreshToken) {
      const stored = await refreshTokenRepository.findValidByRawToken(rawRefreshToken)
      if (stored) {
        await refreshTokenRepository.revokeById(stored.id)
        await invalidateUserSession(stored.userId)
        await this.logAuth(AuditAction.AUTH_LOGOUT, stored.userId, req, { scope: 'current' })
        return
      }
    }
    if (userId) {
      await refreshTokenRepository.revokeAllForUser(userId)
      await userRepository.bumpTokenVersion(userId)
      await invalidateUserSession(userId)
      await this.logAuth(AuditAction.AUTH_LOGOUT, userId, req, { scope: 'all' })
    }
  }

  async logoutAll(userId: string, req: Request): Promise<void> {
    await refreshTokenRepository.revokeAllForUser(userId)
    await userRepository.bumpTokenVersion(userId)
    await invalidateUserSession(userId)
    await this.logAuth(AuditAction.AUTH_LOGOUT, userId, req, { scope: 'all' })
  }

  async forgotPassword(body: ForgotPasswordBody, req: Request): Promise<{ message: string; devToken?: string }> {
    const email = normalizeEmail(body.email)
    const user = await userRepository.findByEmail(email)

    const genericMessage = 'If an account exists for this email, password reset instructions have been sent.'

    // Timing equalization when account does not exist
    if (!user) {
      await passwordService.verify(DUMMY_PASSWORD_HASH, 'timing-equalization').catch(() => false)
      return { message: genericMessage }
    }

    await passwordResetTokenRepository.invalidateActiveForUser(user.id)
    const rawToken = generateOpaqueToken()
    await passwordResetTokenRepository.create({
      userId: user.id,
      rawToken,
      expiresAt: addDurationMs('1h'),
    })

    await this.logAuth(AuditAction.AUTH_PASSWORD_RESET_REQUEST, user.id, req, { email })

    if (env.EMAIL_ENABLED) {
      logger.info({ userId: user.id }, 'Password reset email dispatch is not implemented yet')
    }

    const result: { message: string; devToken?: string } = { message: genericMessage }
    if (env.ALLOW_DEV_RESET_TOKEN && !env.EMAIL_ENABLED) {
      result.devToken = rawToken
    }
    return result
  }

  async resetPassword(body: ResetPasswordBody, req: Request): Promise<void> {
    const lockKey = `reset:${getClientIp(req) ?? 'unknown'}:${body.token.slice(0, 8)}`
    const lock = await loginProtectionService.checkLockout(lockKey)
    if (lock.locked) {
      throw new AuthenticationError('Too many reset attempts. Try again later.')
    }

    const record = await passwordResetTokenRepository.findValidByRawToken(body.token)
    if (!record || record.user.deletedAt || !record.user.isActive) {
      const failures = await loginProtectionService.recordFailure(lockKey)
      await loginProtectionService.applyProgressiveDelay(failures)
      await this.logAuth(AuditAction.AUTH_PASSWORD_RESET_FAILED, undefined, req, {
        reason: 'invalid_token',
      })
      throw new AuthenticationError('Invalid or expired reset token')
    }

    await loginProtectionService.clearFailures(lockKey)
    const passwordHash = await passwordService.hash(body.password)
    await userRepository.updatePassword(record.userId, passwordHash)
    await passwordResetTokenRepository.markUsed(record.id)
    await refreshTokenRepository.revokeAllForUser(record.userId)
    await userRepository.bumpTokenVersion(record.userId)
    await invalidateUserSession(record.userId)
    await this.logAuth(AuditAction.AUTH_PASSWORD_RESET, record.userId, req)
  }

  async getMe(userId: string): Promise<AuthUserResponse> {
    const user = await userRepository.findById(userId)
    if (!user) {
      throw new AuthenticationError('User not found')
    }
    const roleCodes = this.getRoleCodes(user)
    const permissions = await permissionService.getPermissionsForRoles(roleCodes)
    return this.mapUserResponse(user, permissions)
  }

  async updateMe(userId: string, body: UpdateMeBody, req: Request): Promise<AuthUserResponse> {
    const current = await userRepository.findById(userId)
    if (!current) throw new NotFoundError('User not found')

    const email = normalizeEmail(body.email)
    if (email !== current.email) {
      const existing = await userRepository.findByEmail(email)
      if (existing && existing.id !== userId) {
        throw new ConflictError('This email is already taken by another user', {
          field: 'email',
        })
      }
      await userRepository.updateUser(userId, { email })
      await invalidateUserSession(userId)
      await this.logAuth(AuditAction.AUTH_PROFILE_UPDATE, userId, req, {
        email,
      })
    }

    return this.getMe(userId)
  }

  private async issueTokens(
    user: UserWithRoles,
    req: Request,
    rememberMe: boolean,
  ): Promise<AuthTokensResult> {
    const roleCodes = this.getRoleCodes(user)
    const permissions = await permissionService.getPermissionsForRoles(roleCodes)
    const rawRefresh = generateOpaqueToken()
    const expiresAt = addDurationMs(this.refreshExpiresIn(rememberMe))

    await refreshTokenRepository.create({
      userId: user.id,
      rawToken: rawRefresh,
      expiresAt,
      rememberMe,
      ipAddress: getClientIp(req),
      userAgent: req.get('user-agent') ?? undefined,
    })

    const access = tokenService.signAccessToken({
      sub: user.id,
      email: user.email,
      roles: roleCodes,
      tv: user.tokenVersion,
    })

    return {
      accessToken: access.token,
      expiresIn: access.expiresIn,
      refreshToken: rawRefresh,
      refreshTokenExpiresAt: expiresAt,
      user: this.mapUserResponse(user, permissions),
    }
  }

  private async logAuth(
    action: AuditAction,
    actorUserId: string | undefined,
    req: Request,
    metadata?: Prisma.InputJsonValue,
  ): Promise<void> {
    await auditLogRepository.create({
      actorUserId,
      action,
      resourceType: 'auth',
      resourceId: actorUserId,
      metadata,
      ipAddress: getClientIp(req),
      userAgent: req.get('user-agent') ?? undefined,
    })
  }
}

export const authService = new AuthService()
