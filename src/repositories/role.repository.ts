import { prisma } from '../database/prisma.client.js'
import { ROLE_CODES } from '../constants/permissions.js'

export class RoleRepository {
  findByCode(code: string) {
    return prisma.role.findFirst({
      where: { code, deletedAt: null },
    })
  }

  getDefaultUserRole() {
    return this.findByCode(ROLE_CODES.USER)
  }
}

export const roleRepository = new RoleRepository()
