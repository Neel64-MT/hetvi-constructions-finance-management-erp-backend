import type { Prisma } from '@prisma/client'
import { ConflictError } from '../../shared/exceptions/AppError.js'
import type { LockedSheet } from '../../repositories/spreadsheetCell.repository.js'
import { SPREADSHEET_LIMITS as L } from './limits.js'

/** Batch op types whose touched cells are listed in `cells` (others force a client resync). */
export const CELL_OP_TYPES = new Set(['cells', 'clear'])

export async function findReplay<T>(
  tx: Prisma.TransactionClient,
  sheetId: string,
  clientBatchId: string,
): Promise<T | null> {
  const row = await tx.spreadsheetChangeBatch.findUnique({
    where: { sheetId_clientBatchId: { sheetId, clientBatchId } },
    select: { result: true },
  })
  return row?.result ? ({ ...(row.result as object), replayed: true } as T) : null
}

export async function recordBatch(
  tx: Prisma.TransactionClient,
  input: {
    sheetId: string
    userId: string
    clientBatchId: string
    revision: number
    opType: string
    cells: [number, number][]
    result: unknown
  },
): Promise<void> {
  await tx.spreadsheetChangeBatch.create({
    data: {
      sheetId: input.sheetId,
      userId: input.userId,
      clientBatchId: input.clientBatchId,
      revision: input.revision,
      opType: input.opType,
      cells: input.cells,
      result: input.result as Prisma.InputJsonValue,
    },
  })
  if (input.revision % 100 === 0) {
    await tx.spreadsheetChangeBatch.deleteMany({
      where: { sheetId: input.sheetId, revision: { lt: input.revision - L.BATCH_RETENTION } },
    })
  }
}

export function assertStructureVersion(sheet: LockedSheet, expected: number): void {
  if (sheet.structureVersion !== expected) {
    throw new ConflictError('Rows or columns were changed by another user. The sheet will reload.', {
      reason: 'STRUCTURE_CHANGED',
      revision: sheet.revision,
      structureVersion: sheet.structureVersion,
    })
  }
}
