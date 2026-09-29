import { prisma } from '../database/prisma.client.js'
import { hashToken } from '../shared/utils/index.js'

export class RefreshTokenRepository {
  create(data: {
    userId: string
    rawToken: string
    expiresAt: Date
    rememberMe?: boolean
    ipAddress?: string
    userAgent?: string
  }) {
    return prisma.refreshToken.create({
      data: {
        userId: data.userId,
        tokenHash: hashToken(data.rawToken),
        expiresAt: data.expiresAt,
        rememberMe: data.rememberMe ?? false,
        ipAddress: data.ipAddress,
        userAgent: data.userAgent,
      },
    })
  }

  findValidByRawToken(rawToken: string) {
    const tokenHash = hashToken(rawToken)
    return prisma.refreshToken.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: {
        user: {
          include: { userRoles: { include: { role: true } } },
        },
      },
    })
  }

  /** Lookup by hash including revoked tokens — used for refresh reuse detection. */
  findByRawToken(rawToken: string) {
    const tokenHash = hashToken(rawToken)
    return prisma.refreshToken.findFirst({
      where: { tokenHash },
      include: {
        user: {
          include: { userRoles: { include: { role: true } } },
        },
      },
    })
  }

  findById(id: string) {
    return prisma.refreshToken.findFirst({
      where: { id },
      include: {
        user: {
          include: { userRoles: { include: { role: true } } },
        },
      },
    })
  }

  revokeById(id: string, replacedByTokenId?: string) {
    return prisma.refreshToken.update({
      where: { id },
      data: {
        revokedAt: new Date(),
        replacedByTokenId: replacedByTokenId ?? null,
      },
    })
  }

  revokeAllForUser(userId: string) {
    return prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    })
  }
}

export const refreshTokenRepository = new RefreshTokenRepository()
