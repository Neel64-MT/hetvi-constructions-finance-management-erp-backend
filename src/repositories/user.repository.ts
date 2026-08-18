import type { Prisma, User } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export type UserWithRoles = User & {
  userRoles: { role: { id: string; code: string; name: string } }[]
  district?: { id: string; name: string } | null
  agency?: { id: string; name: string } | null
}

const notDeleted: Prisma.UserWhereInput = { deletedAt: null }

export class UserRepository {
  findByEmail(email: string): Promise<UserWithRoles | null> {
    return prisma.user.findFirst({
      where: { email, ...notDeleted },
      include: {
        userRoles: { include: { role: true } },
        district: { select: { id: true, name: true } },
        agency: { select: { id: true, name: true } },
      },
    })
  }

  findById(id: string): Promise<UserWithRoles | null> {
    return prisma.user.findFirst({
      where: { id, ...notDeleted },
      include: {
        userRoles: { include: { role: true } },
        district: { select: { id: true, name: true } },
        agency: { select: { id: true, name: true } },
      },
    })
  }

  list(where: Prisma.UserWhereInput, skip: number, take: number, orderBy: Prisma.UserOrderByWithRelationInput) {
    return prisma.$transaction([
      prisma.user.findMany({
        where: { ...notDeleted, ...where },
        skip,
        take,
        orderBy,
        include: {
          userRoles: { include: { role: true } },
          district: { select: { id: true, name: true } },
          agency: { select: { id: true, name: true } },
        },
      }),
      prisma.user.count({ where: { ...notDeleted, ...where } }),
    ])
  }

  createUser(data: {
    email: string
    name: string
    passwordHash: string
    roleId: string
    phone?: string | null
    districtId?: string | null
    agencyId?: string | null
    isActive?: boolean
  }): Promise<UserWithRoles> {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: data.email,
          name: data.name,
          passwordHash: data.passwordHash,
          phone: data.phone ?? null,
          districtId: data.districtId ?? null,
          agencyId: data.agencyId ?? null,
          isActive: data.isActive ?? true,
        },
      })
      await tx.userRole.create({
        data: { userId: user.id, roleId: data.roleId },
      })
      const full = await tx.user.findFirst({
        where: { id: user.id },
        include: {
          userRoles: { include: { role: true } },
          district: { select: { id: true, name: true } },
          agency: { select: { id: true, name: true } },
        },
      })
      if (!full) throw new Error('Failed to load created user')
      return full
    })
  }

  updateUser(
    id: string,
    data: {
      email?: string
      name?: string
      passwordHash?: string
      phone?: string | null
      districtId?: string | null
      agencyId?: string | null
      isActive?: boolean
      roleId?: string
    },
  ): Promise<UserWithRoles> {
    return prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: {
          ...(data.email !== undefined ? { email: data.email } : {}),
          ...(data.name !== undefined ? { name: data.name } : {}),
          ...(data.passwordHash !== undefined ? { passwordHash: data.passwordHash } : {}),
          ...(data.phone !== undefined ? { phone: data.phone } : {}),
          ...(data.districtId !== undefined ? { districtId: data.districtId } : {}),
          ...(data.agencyId !== undefined ? { agencyId: data.agencyId } : {}),
          ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        },
      })
      if (data.roleId) {
        await tx.userRole.deleteMany({ where: { userId: id } })
        await tx.userRole.create({ data: { userId: id, roleId: data.roleId } })
      }
      const full = await tx.user.findFirst({
        where: { id },
        include: {
          userRoles: { include: { role: true } },
          district: { select: { id: true, name: true } },
          agency: { select: { id: true, name: true } },
        },
      })
      if (!full) throw new Error('Failed to load updated user')
      return full
    })
  }

  softDelete(id: string): Promise<void> {
    return prisma.user
      .update({
        where: { id },
        data: { deletedAt: new Date(), isActive: false },
      })
      .then(() => undefined)
  }

  updateLastLogin(userId: string): Promise<void> {
    return prisma.user
      .update({
        where: { id: userId },
        data: { lastLoginAt: new Date() },
      })
      .then(() => undefined)
  }

  updatePassword(userId: string, passwordHash: string): Promise<void> {
    return prisma.user
      .update({
        where: { id: userId },
        data: { passwordHash },
      })
      .then(() => undefined)
  }

  bumpTokenVersion(userId: string): Promise<number> {
    return prisma.user
      .update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
        select: { tokenVersion: true },
      })
      .then((u) => u.tokenVersion)
  }
}

export const userRepository = new UserRepository()
