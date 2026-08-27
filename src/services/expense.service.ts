import type { Request } from 'express'
import { bankEntryService } from './bankEntry.service.js'
import { cashEntryService } from './cashEntry.service.js'
import { NotFoundError, ConflictError } from '../shared/exceptions/AppError.js'
import type {
  CreateExpenseBody,
  ListExpenseQuery,
  UpdateExpenseBody,
} from '../validators/expense.validator.js'
import {
  findOperatingExpenseById,
  listOperatingExpense,
  resolveRegisterTypeForExpense,
} from './finance/expenseQuery.service.js'
import { refundService } from './refund.service.js'

export class ExpenseService {
  list(query: ListExpenseQuery) {
    return listOperatingExpense(query)
  }

  async getById(id: string) {
    const row = await findOperatingExpenseById(id)
    if (!row) throw new NotFoundError('Expense not found')
    return row
  }

  async create(body: CreateExpenseBody, req: Request) {
    const notes = body.remarks
    if (body.paymentSource === 'bank') {
      return bankEntryService.create(
        {
          operation: 'expense',
          date: body.date,
          title: body.title,
          amount: body.amount,
          bankId: body.bankId!,
          categoryId: body.categoryId,
          subCategoryIds: body.subCategoryIds,
          reference: body.reference,
          notes,
        },
        req,
      )
    }
    return cashEntryService.create(
      {
        operation: 'expense',
        date: body.date,
        title: body.title,
        amount: body.amount,
        categoryId: body.categoryId,
        subCategoryIds: body.subCategoryIds,
        reference: body.reference,
        notes,
      },
      req,
    )
  }

  async update(id: string, body: UpdateExpenseBody, req: Request) {
    const register = await resolveRegisterTypeForExpense(id)
    if (!register) throw new NotFoundError('Expense not found')
    if (body.paymentSource && body.paymentSource !== register) {
      throw new NotFoundError('Cannot change payment source across registers; delete and recreate')
    }
    if (register === 'bank') {
      return bankEntryService.update(
        id,
        {
          operation: 'expense',
          date: body.date,
          title: body.title,
          amount: body.amount,
          bankId: body.bankId,
          categoryId: body.categoryId,
          subCategoryIds: body.subCategoryIds,
          reference: body.reference,
          notes: body.remarks,
        },
        req,
      )
    }
    return cashEntryService.update(
      id,
      {
        operation: 'expense',
        date: body.date,
        title: body.title,
        amount: body.amount,
        categoryId: body.categoryId,
        subCategoryIds: body.subCategoryIds,
        reference: body.reference,
        notes: body.remarks,
      },
      req,
    )
  }

  async remove(id: string, req: Request) {
    const register = await resolveRegisterTypeForExpense(id)
    if (!register) throw new NotFoundError('Expense not found')
    const hasRefunds = await refundService.hasRefunds(id, register)
    if (hasRefunds) {
      throw new ConflictError('Cannot delete expense with existing refunds')
    }
    if (register === 'bank') await bankEntryService.remove(id, req)
    else await cashEntryService.remove(id, req)
  }
}

export const expenseService = new ExpenseService()
