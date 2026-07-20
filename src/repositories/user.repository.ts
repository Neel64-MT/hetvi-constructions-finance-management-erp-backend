import type { User } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export type UserWithRoles = User & {
  userRoles: { role: { code: string } }[]
}

export class UserRepository {
  findByEmail(email: string): Promise<UserWithRoles | null> {
    return prisma.user.findFirst({
      where: { email, deletedAt: null },
      include: { userRoles: { include: { role: true } } },
    })
  }

  findById(id: string): Promise<UserWithRoles | null> {
    return prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: { userRoles: { include: { role: true } } },
    })
  }

  createUser(data: {
    email: string
    name: string
    passwordHash: string
    roleId: string
  }): Promise<UserWithRoles> {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: data.email,
          name: data.name,
          passwordHash: data.passwordHash,
        },
      })
      await tx.userRole.create({
        data: { userId: user.id, roleId: data.roleId },
      })
      const full = await tx.user.findFirst({
        where: { id: user.id },
        include: { userRoles: { include: { role: true } } },
      })
      if (!full) throw new Error('Failed to load created user')
      return full
    })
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
}

export const userRepository = new UserRepository()
