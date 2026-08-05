import type { Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export class SettingRepository {
  findMany(keys: string[]) {
    if (keys.length === 0) return Promise.resolve([])
    return prisma.appSetting.findMany({ where: { key: { in: keys } } })
  }

  findByKey(key: string) {
    return prisma.appSetting.findUnique({ where: { key } })
  }

  upsert(key: string, value: Prisma.InputJsonValue) {
    return prisma.appSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    })
  }
}

export const settingRepository = new SettingRepository()
