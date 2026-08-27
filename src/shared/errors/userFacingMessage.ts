import { Prisma } from '@prisma/client'
import { AppError } from '../exceptions/AppError.js'

/** Constraint / field → short message for end users (import logs, API). */
const FK_USER_MESSAGES: Record<string, string> = {
  loans_agency_id_fkey:
    'The agency for this loan could not be linked. Check that the Party Name exists in Agency Master (or Vendor Master), then try again.',
  loans_vendor_id_fkey:
    'The vendor for this loan could not be linked. Check that the Party Name exists in Vendor Master, then try again.',
  loans_funding_bank_id_fkey:
    'The bank for this loan could not be linked. Check that Bank Type is mapped to a valid bank, then try again.',
  loans_created_by_id_fkey:
    'This loan could not be saved because the user account is missing. Sign in again and retry the import.',
  bank_entries_agency_id_fkey:
    'The agency for this bank entry could not be linked. Check the Party Name in Agency Master.',
  bank_entries_vendor_id_fkey:
    'The vendor for this bank entry could not be linked. Check the Party Name in Vendor Master.',
  bank_entries_bank_id_fkey:
    'The bank for this entry could not be linked. Check that Bank Type is mapped correctly.',
  bank_entries_loan_id_fkey:
    'The related loan for this bank entry could not be found. Check the loan and Party Name, then try again.',
  cash_entries_agency_id_fkey:
    'The agency for this cash entry could not be linked. Check the Party Name in Agency Master.',
  cash_entries_vendor_id_fkey:
    'The vendor for this cash entry could not be linked. Check the Party Name in Vendor Master.',
  bills_agency_id_fkey:
    'The agency for this bill could not be linked. Check the Party Name in Agency Master.',
}

function extractFkConstraint(err: Prisma.PrismaClientKnownRequestError | Error): string {
  const meta = err instanceof Prisma.PrismaClientKnownRequestError ? err.meta : undefined
  const fromMeta = String(meta?.constraint ?? meta?.field_name ?? '').trim()
  if (fromMeta) return fromMeta
  return /constraint:\s*`([^`]+)`/i.exec(err.message)?.[1]?.trim() ?? ''
}

function messageForFkConstraint(constraint: string): string | undefined {
  if (!constraint) return undefined
  if (FK_USER_MESSAGES[constraint]) return FK_USER_MESSAGES[constraint]
  const lower = constraint.toLowerCase()
  if (lower.includes('agency')) {
    return 'The linked agency was not found. Check Party Name in Agency Master, then try again.'
  }
  if (lower.includes('vendor')) {
    return 'The linked vendor was not found. Check Party Name in Vendor Master, then try again.'
  }
  if (lower.includes('bank')) {
    return 'The linked bank was not found. Check Bank Type mapping, then try again.'
  }
  if (lower.includes('loan')) {
    return 'The related loan was not found. Check the loan details and Party Name, then try again.'
  }
  if (lower.includes('site')) {
    return 'The linked site was not found. Check Site Name in Site Master, then try again.'
  }
  if (lower.includes('district')) {
    return 'The linked district was not found. Check District Master, then try again.'
  }
  return undefined
}

function looksTechnical(message: string): boolean {
  return (
    /Invalid\s*`/.test(message) ||
    /Prisma/i.test(message) ||
    /invocation/i.test(message) ||
    /Foreign key constraint/i.test(message) ||
    /Unique constraint/i.test(message) ||
    /\\src\\|\/src\//.test(message) ||
    /\.ts:\d+/.test(message) ||
    message.length > 280
  )
}

/**
 * Map any thrown value to a short, non-technical message suitable for
 * import logs and end-user UI.
 */
export function userFacingErrorMessage(
  err: unknown,
  fallback = 'This row could not be imported. Please review the data and try again.',
): string {
  if (err instanceof AppError) return err.message

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return 'A matching record already exists. This row was not saved again.'
    }
    if (err.code === 'P2025') {
      return 'A related record was not found. Please check linked masters and try again.'
    }
    if (err.code === 'P2003') {
      return (
        messageForFkConstraint(extractFkConstraint(err)) ??
        'A related record is missing or invalid. Please check Party Name, Bank Type, and masters, then try again.'
      )
    }
    return 'This row could not be saved. Please try again or contact support if it continues.'
  }

  if (err instanceof Prisma.PrismaClientValidationError) {
    return 'Some required details are missing or invalid on this row. Please check the Excel values and try again.'
  }

  if (err instanceof Error) {
    const msg = err.message.trim()
    if (!msg) return fallback
    if (!looksTechnical(msg)) return msg

    const fk = extractFkConstraint(err)
    const fkMsg = messageForFkConstraint(fk)
    if (fkMsg) return fkMsg
    if (/Foreign key constraint/i.test(msg)) {
      return 'A related record is missing or invalid. Please check Party Name, Bank Type, and masters, then try again.'
    }
    if (/Unique constraint/i.test(msg) || /P2002/.test(msg)) {
      return 'A matching record already exists. This row was not saved again.'
    }
    return fallback
  }

  return fallback
}
