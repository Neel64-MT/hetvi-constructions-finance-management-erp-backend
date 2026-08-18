import type { Role, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'
import { ROLE_CODES } from '../constants/permissions.js'

export type RoleWithPermissions = Role & {
  rolePermissions: { permissionId: string }[]
}

const notDeleted: Prisma.RoleWhereInput = { deletedAt: null }

export class RoleRepository {
  list(where: Prisma.RoleWhereInput, skip: number, take: number, orderBy: Prisma.RoleOrderByWithRelationInput) {
    return prisma.$transaction([
      prisma.role.findMany({
        where: { ...notDeleted, ...where },
        skip,
        take,
        orderBy,
      }),
      prisma.role.count({ where: { ...notDeleted, ...where } }),
    ])
  }

  findById(id: string): Promise<RoleWithPermissions | null> {
    return prisma.role.findFirst({
      where: { id, ...notDeleted },
      include: { rolePermissions: { select: { permissionId: true } } },
    })
  }

  findByCode(code: string): Promise<Role | null> {
    return prisma.role.findFirst({
      where: { code, ...notDeleted },
    })
  }

  findByCodeIncludingDeleted(code: string): Promise<Role | null> {
    return prisma.role.findUnique({ where: { code } })
  }

  countUsersWithRole(roleId: string): Promise<number> {
    return prisma.userRole.count({ where: { roleId } })
  }

  create(data: Prisma.RoleCreateInput): Promise<Role> {
    return prisma.role.create({ data })
  }

  update(id: string, data: Prisma.RoleUpdateInput): Promise<Role> {
    return prisma.role.update({ where: { id }, data })
  }

  softDelete(id: string): Promise<Role> {
    return prisma.role.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    })
  }

  getDefaultUserRole() {
    return this.findByCode(ROLE_CODES.USER)
  }
}

export const roleRepository = new RoleRepository()
