import type { ImportJobStatus, ImportRowStatus, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'

export class ImportJobRepository {
  create(data: Prisma.ImportJobCreateInput) {
    return prisma.importJob.create({ data })
  }

  findById(id: string) {
    return prisma.importJob.findUnique({
      where: { id },
      include: {
        file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true, storageKey: true } },
        bank: { select: { id: true, name: true } },
      },
    })
  }

  findByIdRaw(id: string) {
    return prisma.importJob.findUnique({ where: { id } })
  }

  update(id: string, data: Prisma.ImportJobUpdateInput) {
    return prisma.importJob.update({ where: { id }, data })
  }

  listForUser(
    createdById: string,
    skip: number,
    take: number,
    resource: string,
    status?: ImportJobStatus[],
  ) {
    const where: Prisma.ImportJobWhereInput = {
      createdById,
      resource,
      ...(status?.length ? { status: { in: status } } : {}),
    }
    return prisma.$transaction([
      prisma.importJob.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          file: { select: { id: true, originalName: true } },
          bank: { select: { id: true, name: true } },
        },
      }),
      prisma.importJob.count({ where }),
    ])
  }

  createRows(
    rows: Array<{
      jobId: string
      excelRow: number
      status: ImportRowStatus
      reason?: string | null
      field?: string | null
      raw?: Prisma.InputJsonValue
      createdEntryId?: string | null
    }>,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? prisma
    return client.importJobRow.createMany({ data: rows })
  }

  listRows(
    jobId: string,
    skip: number,
    take: number,
    status?: ImportRowStatus[],
  ) {
    const where: Prisma.ImportJobRowWhereInput = {
      jobId,
      ...(status?.length ? { status: { in: status } } : {}),
    }
    return prisma.$transaction([
      prisma.importJobRow.findMany({
        where,
        skip,
        take,
        orderBy: { excelRow: 'asc' },
      }),
      prisma.importJobRow.count({ where }),
    ])
  }

  listErrorRows(jobId: string) {
    return prisma.importJobRow.findMany({
      where: { jobId, status: { in: ['failed', 'skipped'] } },
      orderBy: { excelRow: 'asc' },
    })
  }

  /** All row outcomes for rebuilding the combined Success/Failed import log. */
  listAllRows(jobId: string) {
    return prisma.importJobRow.findMany({
      where: { jobId },
      orderBy: { excelRow: 'asc' },
    })
  }

  deleteFailedRows(jobId: string) {
    return prisma.importJobRow.deleteMany({
      where: { jobId, status: 'failed' },
    })
  }

  deleteAllRows(jobId: string) {
    return prisma.importJobRow.deleteMany({ where: { jobId } })
  }

  deleteRowsForExcelRows(jobId: string, excelRows: number[]) {
    if (!excelRows.length) return Promise.resolve({ count: 0 })
    return prisma.importJobRow.deleteMany({
      where: { jobId, excelRow: { in: excelRows } },
    })
  }

  listFailedExcelRows(jobId: string) {
    return prisma.importJobRow.findMany({
      where: { jobId, status: 'failed' },
      select: { excelRow: true },
      orderBy: { excelRow: 'asc' },
    })
  }
}

export const importJobRepository = new ImportJobRepository()
