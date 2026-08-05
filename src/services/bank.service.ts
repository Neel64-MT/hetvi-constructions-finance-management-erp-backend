import type { Bank } from '@prisma/client'
import type { Request } from 'express'
import { AuditAction } from '../enums/auditAction.enum.js'
import { bankRepository } from '../repositories/bank.repository.js'
import { bankEntryRepository } from '../repositories/bankEntry.repository.js'
import { logMasterAudit } from '../shared/audit/auditMaster.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import type { CreateBankBody, ListBanksQuery, UpdateBankBody } from '../validators/bank.validator.js'

export interface BankDto {
  id: string
  name: string
  accountName: string
  accountNumber: string
  ifsc: string
  branchAddress: string
  openingBalance: number
  ccLimit?: number
  status: 'active' | 'inactive'
  notes?: string
  createdAt: string
  updatedAt: string
}

function decimalToNumber(value: { toNumber(): number } | null | undefined): number | undefined {
  if (value == null) return undefined
  return value.toNumber()
}

export function mapBank(row: Bank): BankDto {
  return {
    id: row.id,
    name: row.name,
    accountName: row.accountName,
    accountNumber: row.accountNumber,
    ifsc: row.ifsc,
    branchAddress: row.branchAddress,
    openingBalance: row.openingBalance.toNumber(),
    ccLimit: decimalToNumber(row.ccLimit),
    status: row.status,
    notes: row.notes ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export class BankService {
  async list(query: ListBanksQuery) {
    const where = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? { name: { contains: query.search, mode: 'insensitive' as const } }
        : {}),
    }
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await bankRepository.list(where, skip, query.limit, orderBy)
    return paginatedResult(rows.map(mapBank), query.page, query.limit, total)
  }

  async getById(id: string): Promise<BankDto> {
    const row = await bankRepository.findById(id)
    if (!row) throw new NotFoundError('Bank not found')
    return mapBank(row)
  }

  async create(body: CreateBankBody, req: Request): Promise<BankDto> {
    const existing = await bankRepository.findByName(body.name.trim())
    if (existing) throw new ConflictError('A bank with this name already exists')
    const row = await bankRepository.create({
      name: body.name.trim(),
      accountName: body.accountName?.trim() ?? '',
      accountNumber: body.accountNumber.trim(),
      ifsc: body.ifsc.trim(),
      branchAddress: body.branchAddress ?? '',
      openingBalance: body.openingBalance,
      ccLimit: body.ccLimit ?? null,
      notes: body.notes ?? null,
      status: body.status ?? 'active',
    })
    await logMasterAudit(req, AuditAction.MASTERS_CREATE, 'bank', row.id)
    return mapBank(row)
  }

  async update(id: string, body: UpdateBankBody, req: Request): Promise<BankDto> {
    const current = await bankRepository.findById(id)
    if (!current) throw new NotFoundError('Bank not found')
    if (body.name && body.name.trim().toLowerCase() !== current.name.toLowerCase()) {
      const dup = await bankRepository.findByName(body.name.trim())
      if (dup && dup.id !== id) throw new ConflictError('A bank with this name already exists')
    }
    if (body.openingBalance !== undefined) {
      const hasEntries = await bankEntryRepository.hasAnyForBank(id)
      if (hasEntries) {
        throw new ConflictError(
          'Opening balance cannot be changed after transactions exist; use PATCH /banks/:id/opening-balance before first entry or adjustment entries',
        )
      }
    }
    const row = await bankRepository.update(id, {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.accountName !== undefined ? { accountName: body.accountName.trim() } : {}),
      ...(body.accountNumber !== undefined ? { accountNumber: body.accountNumber.trim() } : {}),
      ...(body.ifsc !== undefined ? { ifsc: body.ifsc.trim() } : {}),
      ...(body.branchAddress !== undefined ? { branchAddress: body.branchAddress } : {}),
      ...(body.openingBalance !== undefined ? { openingBalance: body.openingBalance } : {}),
      ...(body.ccLimit !== undefined ? { ccLimit: body.ccLimit } : {}),
      ...(body.notes !== undefined ? { notes: body.notes ?? null } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
    })
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'bank', id)
    return mapBank(row)
  }

  async setStatus(id: string, status: 'active' | 'inactive', req: Request): Promise<BankDto> {
    const current = await bankRepository.findById(id)
    if (!current) throw new NotFoundError('Bank not found')
    const row = await bankRepository.updateStatus(id, status)
    await logMasterAudit(req, AuditAction.MASTERS_UPDATE, 'bank', id, { status })
    return mapBank(row)
  }

  async remove(id: string, req: Request): Promise<void> {
    const current = await bankRepository.findById(id)
    if (!current) throw new NotFoundError('Bank not found')
    await bankRepository.softDelete(id)
    await logMasterAudit(req, AuditAction.MASTERS_DELETE, 'bank', id)
  }
}

export const bankService = new BankService()
