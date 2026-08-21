import { describe, expect, it } from 'vitest'
import { Prisma } from '@prisma/client'
import { userFacingErrorMessage } from '../../src/shared/errors/userFacingMessage.js'

describe('userFacingErrorMessage', () => {
  it('maps loans_agency_id_fkey to a plain-language message', () => {
    const err = new Prisma.PrismaClientKnownRequestError(
      'Foreign key constraint violated on the constraint: `loans_agency_id_fkey`',
      { code: 'P2003', clientVersion: 'test', meta: { constraint: 'loans_agency_id_fkey' } },
    )
    const msg = userFacingErrorMessage(err)
    expect(msg).toMatch(/agency/i)
    expect(msg).not.toMatch(/Invalid `|Prisma|loan\.create|\\\\src\\\\/)
  })

  it('sanitizes raw Prisma Error text that includes file paths', () => {
    const err = new Error(
      `Invalid \`client.loan.create()\` invocation in
C:\\Users\\MTPC-359\\Desktop\\Project\\HCL FinErp\\backend\\src\\repositories\\loan.repository.ts:79:24

Foreign key constraint violated on the constraint: \`loans_agency_id_fkey\``,
    )
    const msg = userFacingErrorMessage(err)
    expect(msg).toMatch(/agency/i)
    expect(msg).not.toMatch(/loan\.repository|Invalid `|invocation/)
  })

  it('keeps short business errors unchanged', () => {
    expect(userFacingErrorMessage(new Error('Insufficient bank balance (available 100)'))).toBe(
      'Insufficient bank balance (available 100)',
    )
  })
})
