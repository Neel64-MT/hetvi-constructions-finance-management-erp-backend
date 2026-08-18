import type { Prisma, StorageProvider } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export class StoredFileRepository {
  create(data: {
    originalName: string
    storedName: string
    mimeType: string
    sizeBytes: number
    storageProvider: StorageProvider
    storageKey: string
    checksum?: string
    uploadedById?: string
    module?: string
  }) {
    return prisma.storedFile.create({ data })
  }

  findById(id: string) {
    return prisma.storedFile.findFirst({
      where: { id, deletedAt: null },
    })
  }

  findByStorageKey(storageKey: string) {
    return prisma.storedFile.findFirst({
      where: { storageKey, deletedAt: null },
    })
  }

  softDelete(id: string) {
    return prisma.storedFile.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }

  list(
    where: Prisma.StoredFileWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.StoredFileOrderByWithRelationInput,
  ) {
    return prisma.$transaction([
      prisma.storedFile.findMany({ where, skip, take, orderBy }),
      prisma.storedFile.count({ where }),
    ])
  }
}

export const storedFileRepository = new StoredFileRepository()
