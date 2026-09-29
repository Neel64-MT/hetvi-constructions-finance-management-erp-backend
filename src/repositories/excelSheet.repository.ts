import type { Prisma, SpreadsheetRole } from '@prisma/client'
import { prisma } from '../config/database.js'

type Client = Prisma.TransactionClient | typeof prisma

const activeSpreadsheet: Prisma.SpreadsheetWhereInput = { deletedAt: null }

export const spreadsheetSummarySelect = {
  role: true,
  lastOpenedAt: true,
  spreadsheet: {
    select: {
      id: true,
      name: true,
      version: true,
      createdAt: true,
      updatedAt: true,
      owner: { select: { id: true, name: true } },
      _count: { select: { sheets: true } },
    },
  },
} satisfies Prisma.SpreadsheetAccessSelect

export type SpreadsheetSummaryRow = Prisma.SpreadsheetAccessGetPayload<{ select: typeof spreadsheetSummarySelect }>

export class ExcelSheetRepository {
  listForUser(
    where: Prisma.SpreadsheetAccessWhereInput,
    skip: number,
    take: number,
    orderBy: Prisma.SpreadsheetAccessOrderByWithRelationInput[],
  ) {
    const fullWhere: Prisma.SpreadsheetAccessWhereInput = {
      ...where,
      spreadsheet: { ...activeSpreadsheet, ...(where.spreadsheet as Prisma.SpreadsheetWhereInput | undefined) },
    }
    return prisma.$transaction([
      prisma.spreadsheetAccess.findMany({ where: fullWhere, select: spreadsheetSummarySelect, skip, take, orderBy }),
      prisma.spreadsheetAccess.count({ where: fullWhere }),
    ])
  }

  /** Access row for an active spreadsheet, or null when the user has no access. */
  findAccess(spreadsheetId: string, userId: string, client: Client = prisma) {
    return client.spreadsheetAccess.findFirst({
      where: { spreadsheetId, userId, spreadsheet: activeSpreadsheet },
      select: {
        role: true,
        spreadsheet: { select: { id: true, name: true, ownerId: true, version: true } },
      },
    })
  }

  findSummary(spreadsheetId: string, userId: string, client: Client = prisma) {
    return client.spreadsheetAccess.findFirst({
      where: { spreadsheetId, userId, spreadsheet: activeSpreadsheet },
      select: spreadsheetSummarySelect,
    })
  }

  touchOpened(spreadsheetId: string, userId: string) {
    return prisma.spreadsheetAccess.update({
      where: { spreadsheetId_userId: { spreadsheetId, userId } },
      data: { lastOpenedAt: new Date() },
      select: { lastOpenedAt: true },
    })
  }

  createSpreadsheet(
    tx: Prisma.TransactionClient,
    data: { name: string; ownerId: string },
  ) {
    return tx.spreadsheet.create({
      data: {
        name: data.name,
        ownerId: data.ownerId,
        createdById: data.ownerId,
        access: { create: { userId: data.ownerId, role: 'owner', grantedById: data.ownerId } },
      },
      select: { id: true },
    })
  }

  /** Compare-and-swap rename. Returns false when the version no longer matches. */
  async renameIfVersion(id: string, name: string, version: number): Promise<boolean> {
    const res = await prisma.spreadsheet.updateMany({
      where: { id, version, ...activeSpreadsheet },
      data: { name, version: { increment: 1 } },
    })
    return res.count === 1
  }

  async softDelete(id: string): Promise<void> {
    await prisma.spreadsheet.updateMany({ where: { id, ...activeSpreadsheet }, data: { deletedAt: new Date() } })
  }

  touchSpreadsheet(id: string, client: Client = prisma) {
    return client.spreadsheet.update({ where: { id }, data: { updatedAt: new Date() }, select: { id: true } })
  }

  listSheets(spreadsheetId: string, client: Client = prisma) {
    return client.spreadsheetSheet.findMany({ where: { spreadsheetId }, orderBy: { position: 'asc' } })
  }

  findSheet(spreadsheetId: string, sheetId: string, client: Client = prisma) {
    return client.spreadsheetSheet.findFirst({ where: { id: sheetId, spreadsheetId } })
  }

  sheetNamesLower(spreadsheetId: string, client: Client = prisma) {
    return client.spreadsheetSheet
      .findMany({ where: { spreadsheetId }, select: { id: true, name: true } })
      .then((rows) => rows.map((r) => ({ id: r.id, lower: r.name.toLowerCase() })))
  }

  listAccess(spreadsheetId: string) {
    return prisma.spreadsheetAccess.findMany({
      where: { spreadsheetId },
      select: {
        role: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true } },
      },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    })
  }

  upsertAccess(spreadsheetId: string, userId: string, role: SpreadsheetRole, grantedById: string) {
    return prisma.spreadsheetAccess.upsert({
      where: { spreadsheetId_userId: { spreadsheetId, userId } },
      create: { spreadsheetId, userId, role, grantedById },
      update: { role, grantedById },
      select: { role: true },
    })
  }

  deleteAccess(spreadsheetId: string, userId: string) {
    return prisma.spreadsheetAccess.deleteMany({ where: { spreadsheetId, userId, role: { not: 'owner' } } })
  }

  findActiveUser(userId: string) {
    return prisma.user.findFirst({
      where: { id: userId, isActive: true, deletedAt: null },
      select: { id: true, name: true, email: true },
    })
  }

  searchUsers(search: string | undefined, excludeUserId: string, take = 20) {
    return prisma.user.findMany({
      where: {
        isActive: true,
        deletedAt: null,
        id: { not: excludeUserId },
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: { id: true, name: true, email: true },
      orderBy: { name: 'asc' },
      take,
    })
  }
}

export const excelSheetRepository = new ExcelSheetRepository()
