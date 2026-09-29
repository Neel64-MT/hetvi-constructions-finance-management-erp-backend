import type { Request } from 'express'
import type { SpreadsheetRole, SpreadsheetSheet } from '@prisma/client'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { excelSheetRepository } from '../../repositories/excelSheet.repository.js'
import { logCommonAudit } from '../../shared/audit/auditCommon.js'
import {
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ValidationAppError,
} from '../../shared/exceptions/AppError.js'

const RANK: Record<SpreadsheetRole, number> = { viewer: 1, editor: 2, owner: 3 }

export interface AccessContext {
  userId: string
  role: SpreadsheetRole
  spreadsheet: { id: string; name: string; ownerId: string; version: number }
}

export function currentUserId(req: Request): string {
  const id = req.user?.id
  if (!id) throw new AuthenticationError()
  return id
}

export function roleAtLeast(role: SpreadsheetRole, min: SpreadsheetRole): boolean {
  return RANK[role] >= RANK[min]
}

const ACTION_LABEL: Record<SpreadsheetRole, string> = {
  viewer: 'view',
  editor: 'edit',
  owner: 'manage',
}

export class SpreadsheetAccessService {
  /**
   * Resolves the caller's role on a spreadsheet. Users without any access get 404
   * (never 403) so spreadsheet ids cannot be probed.
   */
  async require(req: Request, spreadsheetId: string, min: SpreadsheetRole): Promise<AccessContext> {
    const userId = currentUserId(req)
    const row = await excelSheetRepository.findAccess(spreadsheetId, userId)
    if (!row) throw new NotFoundError('Spreadsheet not found')
    if (!roleAtLeast(row.role, min)) {
      throw new AuthorizationError(`You do not have permission to ${ACTION_LABEL[min]} this spreadsheet`)
    }
    return { userId, role: row.role, spreadsheet: row.spreadsheet }
  }

  /** Same as `require` and also verifies the sheet belongs to the spreadsheet. */
  async requireSheet(
    req: Request,
    spreadsheetId: string,
    sheetId: string,
    min: SpreadsheetRole,
  ): Promise<AccessContext & { sheet: SpreadsheetSheet }> {
    const ctx = await this.require(req, spreadsheetId, min)
    const sheet = await excelSheetRepository.findSheet(spreadsheetId, sheetId)
    if (!sheet) throw new NotFoundError('Sheet not found')
    return { ...ctx, sheet }
  }

  async listAccess(req: Request, spreadsheetId: string) {
    await this.require(req, spreadsheetId, 'owner')
    const rows = await excelSheetRepository.listAccess(spreadsheetId)
    const order: Record<SpreadsheetRole, number> = { owner: 0, editor: 1, viewer: 2 }
    return rows
      .map((r) => ({ userId: r.user.id, name: r.user.name, email: r.user.email, role: r.role, grantedAt: r.createdAt }))
      .sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name))
  }

  async setAccess(req: Request, spreadsheetId: string, targetUserId: string, role: 'editor' | 'viewer') {
    const ctx = await this.require(req, spreadsheetId, 'owner')
    if (targetUserId === ctx.spreadsheet.ownerId) {
      throw new ValidationAppError('The owner already has full access', [
        { field: 'userId', message: 'Cannot change the owner role' },
      ])
    }
    const user = await excelSheetRepository.findActiveUser(targetUserId)
    if (!user) throw new NotFoundError('User not found')
    const existing = await excelSheetRepository.findAccess(spreadsheetId, targetUserId)
    await excelSheetRepository.upsertAccess(spreadsheetId, targetUserId, role, ctx.userId)
    await logCommonAudit(
      req,
      AuditAction.SPREADSHEETS_ACCESS_CHANGE,
      'spreadsheet',
      spreadsheetId,
      { targetUserId, action: existing ? 'update' : 'grant' },
      existing ? { role: existing.role } : null,
      { role },
    )
    return { userId: user.id, name: user.name, email: user.email, role }
  }

  async revokeAccess(req: Request, spreadsheetId: string, targetUserId: string): Promise<void> {
    const ctx = await this.require(req, spreadsheetId, 'owner')
    if (targetUserId === ctx.spreadsheet.ownerId) {
      throw new ValidationAppError('The owner cannot be removed', [
        { field: 'userId', message: 'Cannot revoke the owner' },
      ])
    }
    const existing = await excelSheetRepository.findAccess(spreadsheetId, targetUserId)
    if (!existing) throw new NotFoundError('User does not have access')
    await excelSheetRepository.deleteAccess(spreadsheetId, targetUserId)
    await logCommonAudit(
      req,
      AuditAction.SPREADSHEETS_ACCESS_CHANGE,
      'spreadsheet',
      spreadsheetId,
      { targetUserId, action: 'revoke' },
      { role: existing.role },
      null,
    )
  }

  /** Minimal user directory for the share dialog (id, name, email only). */
  async shareCandidates(req: Request, search?: string) {
    return excelSheetRepository.searchUsers(search || undefined, currentUserId(req))
  }
}

export const spreadsheetAccessService = new SpreadsheetAccessService()
