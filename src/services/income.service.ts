import type { Request } from 'express'
import { bankEntryService } from './bankEntry.service.js'
import { cashEntryService } from './cashEntry.service.js'
import { NotFoundError } from '../shared/exceptions/AppError.js'
import type {
  CreateIncomeBody,
  ListIncomeQuery,
  UpdateIncomeBody,
} from '../validators/income.validator.js'
import {
  findOperatingIncomeById,
  listOperatingIncome,
  resolveRegisterTypeForIncome,
} from './finance/incomeQuery.service.js'

export class IncomeService {
  list(query: ListIncomeQuery) {
    return listOperatingIncome(query)
  }

  async getById(id: string) {
    const row = await findOperatingIncomeById(id)
    if (!row) throw new NotFoundError('Income not found')
    return row
  }

  async create(body: CreateIncomeBody, req: Request) {
    const notes = body.remarks
    if (body.paymentSource === 'bank') {
      return bankEntryService.create(
        {
          operation: 'income',
          date: body.date,
          title: body.title,
          amount: body.amount,
          bankId: body.bankId!,
          categoryId: body.categoryId,
          subCategoryId: body.subCategoryId,
          agencyId: body.agencyId,
          districtId: body.districtId,
          reference: body.reference,
          notes,
          attachmentKey: body.attachmentKey,
        },
        req,
      )
    }
    return cashEntryService.create(
      {
        operation: 'income',
        date: body.date,
        title: body.title,
        amount: body.amount,
        categoryId: body.categoryId,
        subCategoryId: body.subCategoryId,
        agencyId: body.agencyId,
        districtId: body.districtId,
        reference: body.reference,
        notes,
        attachmentKey: body.attachmentKey,
      },
      req,
    )
  }

  async update(id: string, body: UpdateIncomeBody, req: Request) {
    const register = await resolveRegisterTypeForIncome(id)
    if (!register) throw new NotFoundError('Income not found')

    if (body.paymentSource === 'cash' && register === 'bank') {
      throw new NotFoundError('Cannot change payment source across registers; delete and recreate')
    }
    if (body.paymentSource === 'bank' && register === 'cash') {
      throw new NotFoundError('Cannot change payment source across registers; delete and recreate')
    }

    if (register === 'bank') {
      return bankEntryService.update(
        id,
        {
          operation: 'income',
          date: body.date,
          title: body.title,
          amount: body.amount,
          bankId: body.bankId,
          categoryId: body.categoryId,
          subCategoryId: body.subCategoryId,
          agencyId: body.agencyId,
          districtId: body.districtId,
          reference: body.reference,
          notes: body.remarks,
          attachmentKey: body.attachmentKey,
        },
        req,
      )
    }
    return cashEntryService.update(
      id,
      {
        operation: 'income',
        date: body.date,
        title: body.title,
        amount: body.amount,
        categoryId: body.categoryId,
        subCategoryId: body.subCategoryId,
        agencyId: body.agencyId,
        districtId: body.districtId,
        reference: body.reference,
        notes: body.remarks,
        attachmentKey: body.attachmentKey,
      },
      req,
    )
  }

  async remove(id: string, req: Request) {
    const register = await resolveRegisterTypeForIncome(id)
    if (!register) throw new NotFoundError('Income not found')
    if (register === 'bank') await bankEntryService.remove(id, req)
    else await cashEntryService.remove(id, req)
  }
}

export const incomeService = new IncomeService()
