import type { Request } from 'express'
import type { Prisma } from '@prisma/client'
import { AuditAction } from '../enums/auditAction.enum.js'
import { investorRepository } from '../repositories/investor.repository.js'
import { logFinanceAudit } from '../shared/audit/auditFinance.js'
import { mapInvestor, normalizePhoneDigits, phoneMatchKey } from '../shared/finance/investmentDto.js'
import { ConflictError, NotFoundError } from '../shared/exceptions/AppError.js'
import { paginatedResult } from '../shared/utils/index.js'
import type {
  CreateInvestorBody,
  ListInvestorsQuery,
  UpdateInvestorBody,
} from '../validators/investor.validator.js'

function buildWhere(query: ListInvestorsQuery): Prisma.InvestorWhereInput {
  const search = query.search?.trim()
  return {
    ...(query.status ? { status: query.status } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' as const } },
            { phone: { contains: search, mode: 'insensitive' as const } },
            { email: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  }
}

export class InvestorService {
  async list(query: ListInvestorsQuery) {
    const where = buildWhere(query)
    const skip = (query.page - 1) * query.limit
    const orderBy = { [query.sortBy]: query.sortOrder }
    const [rows, total] = await investorRepository.list(where, skip, query.limit, orderBy)
    return paginatedResult(rows.map(mapInvestor), query.page, query.limit, total)
  }

  async getById(id: string) {
    const row = await investorRepository.findById(id)
    if (!row) throw new NotFoundError('Investor not found')
    return mapInvestor(row)
  }

  async create(body: CreateInvestorBody, req: Request) {
    const phone = normalizePhoneDigits(body.phone) || body.phone.trim()
    await this.assertUniquePhone(phone)
    if (body.email) await this.assertUniqueEmail(body.email)

    const row = await investorRepository.create({
      name: body.name.trim(),
      phone,
      email: body.email ?? null,
      address: body.address?.trim() || null,
      status: body.status ?? 'active',
    })
    await logFinanceAudit(req, AuditAction.INVESTORS_CREATE, 'investor', row.id, {
      name: row.name,
      phone: row.phone,
    })
    return mapInvestor(row)
  }

  async update(id: string, body: UpdateInvestorBody, req: Request) {
    const current = await investorRepository.findById(id)
    if (!current) throw new NotFoundError('Investor not found')

    if (body.phone !== undefined) {
      const phone = normalizePhoneDigits(body.phone) || body.phone.trim()
      if (phoneMatchKey(phone) !== phoneMatchKey(current.phone)) {
        await this.assertUniquePhone(phone, id)
      }
    }
    if (body.email !== undefined && body.email) {
      if (body.email.toLowerCase() !== (current.email ?? '').toLowerCase()) {
        await this.assertUniqueEmail(body.email, id)
      }
    }

    const row = await investorRepository.update(id, {
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.phone !== undefined
        ? { phone: normalizePhoneDigits(body.phone) || body.phone.trim() }
        : {}),
      ...(body.email !== undefined ? { email: body.email || null } : {}),
      ...(body.address !== undefined ? { address: body.address?.trim() || null } : {}),
      ...(body.status !== undefined ? { status: body.status } : {}),
    })
    await logFinanceAudit(req, AuditAction.INVESTORS_UPDATE, 'investor', id)
    return mapInvestor(row)
  }

  async remove(id: string, req: Request) {
    const current = await investorRepository.findById(id)
    if (!current) throw new NotFoundError('Investor not found')
    const invCount = await investorRepository.countActiveInvestments(id)
    if (invCount > 0) {
      throw new ConflictError('Cannot delete investor with existing investments')
    }
    await investorRepository.softDelete(id)
    await logFinanceAudit(req, AuditAction.INVESTORS_DELETE, 'investor', id)
  }

  private async assertUniquePhone(phone: string, excludeId?: string) {
    const key = phoneMatchKey(phone)
    if (key.length < 10) return
    const dup = await investorRepository.findByPhoneKey(key, excludeId)
    if (dup) throw new ConflictError('An investor with this phone number already exists')
  }

  private async assertUniqueEmail(email: string, excludeId?: string) {
    const dup = await investorRepository.findByEmail(email, excludeId)
    if (dup) throw new ConflictError('An investor with this email already exists')
  }
}

export const investorService = new InvestorService()
