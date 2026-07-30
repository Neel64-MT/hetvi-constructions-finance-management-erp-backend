import type { FinanceTransfer, Prisma } from '@prisma/client'
import { prisma } from '../database/prisma.client.js'
import { decimalToNumber, formatDateOnly } from '../shared/finance/money.js'
import type { TransferDetailDto, TransferLegDto } from '../shared/finance/transferDto.js'

const active: Prisma.FinanceTransferWhereInput = { deletedAt: null }

export class FinanceTransferRepository {
  create(data: Prisma.FinanceTransferCreateInput, tx?: Prisma.TransactionClient): Promise<FinanceTransfer> {
    const client = tx ?? prisma
    return client.financeTransfer.create({ data })
  }

  findById(id: string): Promise<FinanceTransfer | null> {
    return prisma.financeTransfer.findFirst({ where: { id, ...active } })
  }

  softDelete(id: string, tx?: Prisma.TransactionClient): Promise<FinanceTransfer> {
    const client = tx ?? prisma
    return client.financeTransfer.update({
      where: { id },
      data: { deletedAt: new Date() },
    })
  }

  /**
   * Bank → Partner transfers for a partner that do not yet have an active
   * Partner → Cash child transfer.
   */
  async listOpenBankToPartner(partnerId: string) {
    const rows = await prisma.financeTransfer.findMany({
      where: {
        deletedAt: null,
        kind: 'bank_to_partner',
        partnerId,
        childTransfers: { none: { deletedAt: null, kind: 'partner_to_cash' } },
      },
      include: {
        bank: { select: { id: true, name: true } },
        partner: { select: { id: true, name: true } },
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    })
    return rows.map((row) => ({
      id: row.id,
      date: formatDateOnly(row.date),
      amount: decimalToNumber(row.amount),
      bankId: row.bankId,
      bankName: row.bank.name,
      partnerId: row.partnerId!,
      partnerName: row.partner?.name ?? 'Partner',
      reference: row.reference ?? undefined,
      notes: row.notes ?? undefined,
    }))
  }

  async findByIdWithLegs(id: string): Promise<TransferDetailDto | null> {
    const transfer = await prisma.financeTransfer.findFirst({
      where: { id, ...active },
      include: {
        bank: { select: { id: true, name: true } },
        toBank: { select: { id: true, name: true } },
        partner: { select: { id: true, name: true } },
        vendor: { select: { id: true, name: true } },
        childTransfers: {
          where: active,
          include: {
            bank: { select: { id: true, name: true } },
            toBank: { select: { id: true, name: true } },
            partner: { select: { id: true, name: true } },
            vendor: { select: { id: true, name: true } },
          },
        },
      },
    })
    if (!transfer) return null

    const [bankEntries, cashEntries, partnerEntries] = await Promise.all([
      prisma.bankEntry.findMany({
        where: { transferId: id, deletedAt: null },
        include: { bank: { select: { id: true, name: true } } },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.cashEntry.findMany({
        where: { transferId: id, deletedAt: null },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      }),
      prisma.partnerEntry.findMany({
        where: { transferId: id, deletedAt: null },
        include: { partner: { select: { id: true, name: true } } },
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      }),
    ])

    const legs: TransferLegDto[] = [
      ...bankEntries.map((e) => ({
        id: e.id,
        registerType: 'bank' as const,
        date: formatDateOnly(e.date),
        title: e.title,
        entryType: e.entryType,
        amount: decimalToNumber(e.amount),
        bankId: e.bankId,
        bankName: e.bank.name,
      })),
      ...cashEntries.map((e) => ({
        id: e.id,
        registerType: 'cash' as const,
        date: formatDateOnly(e.date),
        title: e.title,
        entryType: e.entryType,
        amount: decimalToNumber(e.amount),
      })),
      ...partnerEntries.map((e) => ({
        id: e.id,
        registerType: 'partner' as const,
        date: formatDateOnly(e.date),
        title: e.title,
        entryType: e.entryType,
        amount: decimalToNumber(e.amount),
        partnerId: e.partnerId,
        partnerName: e.partner.name,
      })),
    ]

    const childTransfers = await Promise.all(
      transfer.childTransfers.map(async (child) => {
        const detail = await this.findByIdWithLegs(child.id)
        return detail!
      }),
    )

    return {
      id: transfer.id,
      kind: transfer.kind,
      date: formatDateOnly(transfer.date),
      title: legs[0]?.title ?? 'Finance transfer',
      amount: decimalToNumber(transfer.amount),
      bankId: transfer.bankId,
      toBankId: transfer.toBankId ?? undefined,
      partnerId: transfer.partnerId ?? undefined,
      vendorId: transfer.vendorId ?? undefined,
      vendorName: transfer.vendor?.name,
      parentTransferId: transfer.parentTransferId ?? undefined,
      reference: transfer.reference ?? undefined,
      notes: transfer.notes ?? undefined,
      legs,
      childTransfers: childTransfers.length > 0 ? childTransfers : undefined,
    }
  }
}

export const financeTransferRepository = new FinanceTransferRepository()
