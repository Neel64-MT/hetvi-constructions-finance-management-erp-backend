import type { Request } from 'express'
import { AuditAction } from '../enums/auditAction.enum.js'
import { agencyRepository } from '../repositories/agency.repository.js'
import { districtRepository } from '../repositories/district.repository.js'
import { refreshTokenRepository } from '../repositories/refreshToken.repository.js'
import { roleRepository } from '../repositories/role.repository.js'
import type { UserWithRoles } from '../repositories/user.repository.js'
import { userRepository } from '../repositories/user.repository.js'
import { passwordService } from './password.service.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { invalidateUserSession } from './common/cache/index.js'
import { permissionService } from './permission.service.js'
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationAppError,
} from '../shared/exceptions/AppError.js'
import { normalizeEmail, paginatedResult, pickDisplayRole } from '../shared/utils/index.js'
import { ROLE_CODES, type RoleCode } from '../constants/permissions.js'
import { prisma } from '../database/prisma.client.js'
import type { CreateUserBody, ListUsersQuery, UpdateUserBody } from '../validators/user.validator.js'

export interface UserAdminDto {
  id: string
  name: string
  email: string
  phone?: string
  isActive: boolean
  roleId: string
  roleCode: string
  roles: RoleCode[]
  displayRole: string
  districtId?: string
  districtName?: string
  agencyId?: string
  agencyName?: string
  createdAt: string
  updatedAt: string
  lastLoginAt?: string
}

function mapUser(row: UserWithRoles): UserAdminDto {
  const roles = row.userRoles.map((ur) => ur.role.code as RoleCode)
  const primaryRole = row.userRoles[0]?.role
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone ?? undefined,
    isActive: row.isActive,
    roleId: primaryRole?.id ?? '',
    roleCode: primaryRole?.code ?? '',
    roles,
    displayRole: pickDisplayRole(roles),
    districtId: row.districtId ?? undefined,
    districtName: row.district?.name,
    agencyId: row.agencyId ?? undefined,
    agencyName: row.agency?.name,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastLoginAt: row.lastLoginAt?.toISOString(),
  }
}

export class UserAdminService {
  private async validateLocation(
    districtId?: string | null,
    agencyId?: string | null,
  ): Promise<{ agencyDistrictId?: string | null }> {
    if (districtId) {
      const district = await districtRepository.findById(districtId)
      if (!district) throw new ValidationAppError('Invalid district', { field: 'districtId' })
    }
    if (agencyId) {
      const agency = await agencyRepository.findById(agencyId)
      if (!agency) throw new ValidationAppError('Invalid agency', { field: 'agencyId' })
      if (districtId && agency.districtId !== districtId) {
        throw new ValidationAppError('Agency does not belong to the selected district', {
          field: 'agencyId',
        })
      }
      if (!districtId) {
        return { agencyDistrictId: agency.districtId }
      }
    }
    return {}
  }

  private async validateRole(roleId: string) {
    const role = await roleRepository.findById(roleId)
    if (!role) throw new ValidationAppError('Invalid role', { field: 'roleId' })
    if (!role.isActive) throw new ValidationAppError('Role is not active', { field: 'roleId' })
    return role
  }

  private isAdminUser(user: UserWithRoles): boolean {
    return user.userRoles.some((ur) => ur.role.code === ROLE_CODES.ADMIN)
  }

  private async countActiveAdmins(): Promise<number> {
    return prisma.user.count({
      where: {
        deletedAt: null,
        isActive: true,
        userRoles: { some: { role: { code: ROLE_CODES.ADMIN } } },
      },
    })
  }

  private assertNotSelf(targetId: string, req: Request, action: string): void {
    if (req.user?.id === targetId) {
      throw new AuthorizationError(`Cannot ${action} your own account`)
    }
  }

  private async assertNotLastAdmin(user: UserWithRoles, removingAdminPrivilege: boolean): Promise<void> {
    if (!removingAdminPrivilege || !this.isAdminUser(user)) return
    const admins = await this.countActiveAdmins()
    if (admins <= 1) {
      throw new AuthorizationError('Cannot remove or demote the last active admin')
    }
  }

  private listWhere(query: ListUsersQuery) {
    return {
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.districtId ? { districtId: query.districtId } : {}),
      ...(query.agencyId ? { agencyId: query.agencyId } : {}),
      ...(query.roleId ? { userRoles: { some: { roleId: query.roleId } } } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' as const } },
              { email: { contains: query.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    }
  }

  async list(query: ListUsersQuery) {
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await userRepository.list(this.listWhere(query), skip, query.limit, orderBy)
    return paginatedResult(rows.map(mapUser), query.page, query.limit, total)
  }

  async getById(id: string): Promise<UserAdminDto> {
    const row = await userRepository.findById(id)
    if (!row) throw new NotFoundError('User not found')
    return mapUser(row)
  }

  async create(body: CreateUserBody, req: Request): Promise<UserAdminDto> {
    const email = normalizeEmail(body.email)
    const existing = await userRepository.findByEmail(email)
    if (existing) throw new ConflictError('A user with this email already exists')
    await this.validateRole(body.roleId)
    const loc = await this.validateLocation(body.districtId, body.agencyId)
    const districtId = body.districtId ?? loc.agencyDistrictId ?? null
    const passwordHash = await passwordService.hash(body.password)
    const user = await userRepository.createUser({
      email,
      name: body.name.trim(),
      passwordHash,
      roleId: body.roleId,
      phone: body.phone ?? null,
      districtId,
      agencyId: body.agencyId ?? null,
      isActive: body.isActive,
    })
    await logMasterAudit(req, AuditAction.MASTERS_CREATE, 'user', user.id)
    return mapUser(user)
  }

  async update(id: string, body: UpdateUserBody, req: Request): Promise<UserAdminDto> {
    const current = await userRepository.findById(id)
    if (!current) throw new NotFoundError('User not found')
    if (body.isActive === false) {
      this.assertNotSelf(id, req, 'deactivate')
      await this.assertNotLastAdmin(current, true)
    }
    if (body.roleId) {
      const newRole = await this.validateRole(body.roleId)
      if (this.isAdminUser(current) && newRole.code !== ROLE_CODES.ADMIN) {
        this.assertNotSelf(id, req, 'demote')
        await this.assertNotLastAdmin(current, true)
      }
    }
    if (body.email) {
      const email = normalizeEmail(body.email)
      if (email !== current.email) {
        const dup = await userRepository.findByEmail(email)
        if (dup && dup.id !== id) throw new ConflictError('A user with this email already exists')
      }
    }
    const districtId = body.districtId !== undefined ? body.districtId : current.districtId
    const agencyId = body.agencyId !== undefined ? body.agencyId : current.agencyId
    await this.validateLocation(districtId, agencyId)
    let passwordHash: string | undefined
    if (body.password) passwordHash = await passwordService.hash(body.password)
    const user = await userRepository.updateUser(id, {
      ...(body.email !== undefined ? { email: normalizeEmail(body.email) } : {}),
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(passwordHash ? { passwordHash } : {}),
      ...(body.phone !== undefined ? { phone: body.phone ?? null } : {}),
      ...(body.districtId !== undefined ? { districtId: body.districtId } : {}),
      ...(body.agencyId !== undefined ? { agencyId: body.agencyId } : {}),
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      ...(body.roleId !== undefined ? { roleId: body.roleId } : {}),
    })
    if (body.isActive === false || body.password || body.roleId !== undefined) {
      await refreshTokenRepository.revokeAllForUser(id)
      await userRepository.bumpTokenVersion(id)
    }
    await invalidateUserSession(id)
    if (body.roleId !== undefined) await permissionService.clearCache()
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'user', id)
    return mapUser(user)
  }

  async setStatus(id: string, isActive: boolean, req: Request): Promise<UserAdminDto> {
    const current = await userRepository.findById(id)
    if (!current) throw new NotFoundError('User not found')
    if (!isActive) {
      this.assertNotSelf(id, req, 'deactivate')
      await this.assertNotLastAdmin(current, true)
    }
    const user = await userRepository.updateUser(id, { isActive })
    if (!isActive) {
      await refreshTokenRepository.revokeAllForUser(id)
      await userRepository.bumpTokenVersion(id)
    }
    await invalidateUserSession(id)
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'user', id, { isActive })
    return mapUser(user)
  }

  async remove(id: string, req: Request): Promise<void> {
    const current = await userRepository.findById(id)
    if (!current) throw new NotFoundError('User not found')
    this.assertNotSelf(id, req, 'delete')
    await this.assertNotLastAdmin(current, true)
    await refreshTokenRepository.revokeAllForUser(id)
    await userRepository.bumpTokenVersion(id)
    await userRepository.softDelete(id)
    await invalidateUserSession(id)
    await logMasterAudit(req, AuditAction.MASTERS_DELETE, 'user', id)
  }
}

export const userAdminService = new UserAdminService()
