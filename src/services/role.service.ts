import type { Role } from '@prisma/client'
import type { Request } from 'express'
import { AuditAction } from '../enums/auditAction.enum.js'
import { roleRepository } from '../repositories/role.repository.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { ConflictError, NotFoundError, ValidationAppError } from '../shared/exceptions/AppError.js'
import { permissionService } from './permission.service.js'
import { paginatedResult, slugifyRoleCode } from '../shared/utils/index.js'
import type { CreateRoleBody, ListRolesQuery, UpdateRoleBody } from '../validators/role.validator.js'

export interface RoleDto {
  id: string
  code: string
  name: string
  description?: string
  isSystem: boolean
  isActive: boolean
  permissionIds?: string[]
  createdAt: string
  updatedAt: string
}

function mapRole(row: Role, permissionIds?: string[]): RoleDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description ?? undefined,
    isSystem: row.isSystem,
    isActive: row.isActive,
    ...(permissionIds ? { permissionIds } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export class RoleService {
  private buildWhere(query: ListRolesQuery) {
    return {
      ...(query.status === 'active' ? { isActive: true } : {}),
      ...(query.status === 'inactive' ? { isActive: false } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' as const } },
              { code: { contains: query.search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    }
  }

  async list(query: ListRolesQuery) {
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await roleRepository.list(this.buildWhere(query), skip, query.limit, orderBy)
    return paginatedResult(
      rows.map((r) => mapRole(r)),
      query.page,
      query.limit,
      total,
    )
  }

  async getById(id: string): Promise<RoleDto> {
    const row = await roleRepository.findById(id)
    if (!row) throw new NotFoundError('Role not found')
    const permissionIds = row.rolePermissions.map((rp) => rp.permissionId)
    return mapRole(row, permissionIds)
  }

  async create(body: CreateRoleBody, req: Request): Promise<RoleDto> {
    const code = body.code ?? slugifyRoleCode(body.name)
    const existing = await roleRepository.findByCodeIncludingDeleted(code)
    if (existing && !existing.deletedAt) {
      throw new ConflictError('A role with this code already exists')
    }
    if (existing?.deletedAt) {
      throw new ConflictError('This role code was used previously; choose a different code')
    }
    const row = await roleRepository.create({
      code,
      name: body.name.trim(),
      description: body.description ?? null,
      isActive: body.isActive ?? true,
      isSystem: false,
    })
    await logMasterAudit(req, AuditAction.MASTERS_CREATE, 'role', row.id, { code })
    return mapRole(row)
  }

  async update(id: string, body: UpdateRoleBody, req: Request): Promise<RoleDto> {
    const current = await roleRepository.findById(id)
    if (!current) throw new NotFoundError('Role not found')
    if (current.isSystem && body.name !== undefined && body.name.trim() !== current.name) {
      throw new ValidationAppError('System role name cannot be changed', { field: 'name' })
    }
    const row = await roleRepository.update(id, {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
    })
    await permissionService.clearCache()
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'role', id)
    return mapRole(row)
  }

  async setStatus(id: string, isActive: boolean, req: Request): Promise<RoleDto> {
    const current = await roleRepository.findById(id)
    if (!current) throw new NotFoundError('Role not found')
    if (current.isSystem && !isActive) {
      throw new ValidationAppError('System roles cannot be deactivated', { field: 'isActive' })
    }
    const row = await roleRepository.update(id, { isActive })
    await permissionService.clearCache()
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'role', id, { isActive })
    return mapRole(row)
  }

  async remove(id: string, req: Request): Promise<void> {
    const current = await roleRepository.findById(id)
    if (!current) throw new NotFoundError('Role not found')
    if (current.isSystem) {
      throw new ValidationAppError('System roles cannot be deleted', {})
    }
    const assigned = await roleRepository.countUsersWithRole(id)
    if (assigned > 0) {
      throw new ConflictError('Role is assigned to users and cannot be deleted')
    }
    await roleRepository.softDelete(id)
    await permissionService.clearCache()
    await logMasterAudit(req, AuditAction.MASTERS_DELETE, 'role', id)
  }
}

export const roleService = new RoleService()
