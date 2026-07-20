import { prisma } from '../database/prisma.client.js'
import { hashToken } from '../shared/utils/index.js'

export class PasswordResetTokenRepository {
  invalidateActiveForUser(userId: string) {
    return prisma.passwordResetToken.updateMany({
      where: { userId, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    })
  }

  create(data: { userId: string; rawToken: string; expiresAt: Date }) {
    return prisma.passwordResetToken.create({
      data: {
        userId: data.userId,
        tokenHash: hashToken(data.rawToken),
        expiresAt: data.expiresAt,
      },
    })
  }

  findValidByRawToken(rawToken: string) {
    return prisma.passwordResetToken.findFirst({
      where: {
        tokenHash: hashToken(rawToken),
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { user: true },
    })
  }

  markUsed(id: string) {
    return prisma.passwordResetToken.update({
      where: { id },
      data: { usedAt: new Date() },
    })
  }
}

export const passwordResetTokenRepository = new PasswordResetTokenRepository()
