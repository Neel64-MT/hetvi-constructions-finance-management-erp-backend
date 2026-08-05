import type { CapexOpex, EntryClass, EntryType, FlowType } from '@prisma/client'

export type BankOperation = 'deposit' | 'withdrawal' | 'income' | 'expense'
export type CashOperation = 'income' | 'expense' | 'adjustment'

export function bankOperationToEntry(
  operation: BankOperation,
): { entryClass: EntryClass; flowType: FlowType | null; entryType: EntryType } {
  switch (operation) {
    case 'deposit':
      return { entryClass: 'movement', flowType: null, entryType: 'credit' }
    case 'withdrawal':
      return { entryClass: 'movement', flowType: null, entryType: 'debit' }
    case 'income':
      return { entryClass: 'operating', flowType: 'income', entryType: 'credit' }
    case 'expense':
      return { entryClass: 'operating', flowType: 'expense', entryType: 'debit' }
  }
}

export function cashOperationToEntry(
  operation: CashOperation,
): { entryClass: EntryClass; flowType: FlowType | null; entryType: EntryType } {
  switch (operation) {
    case 'income':
      return { entryClass: 'operating', flowType: 'income', entryType: 'credit' }
    case 'expense':
      return { entryClass: 'operating', flowType: 'expense', entryType: 'debit' }
    case 'adjustment':
      return { entryClass: 'adjustment', flowType: null, entryType: 'credit' }
  }
}

export const DEFAULT_CAPEX: CapexOpex = 'other'
