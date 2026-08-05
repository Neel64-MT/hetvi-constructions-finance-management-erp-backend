export type TransferLegDto = {
  id: string
  registerType: 'bank' | 'cash' | 'partner'
  date: string
  title: string
  entryType: 'credit' | 'debit'
  amount: number
  bankId?: string
  bankName?: string
  partnerId?: string
  partnerName?: string
}

export type TransferDetailDto = {
  id: string
  kind: string
  date: string
  title: string
  amount: number
  bankId: string
  toBankId?: string
  partnerId?: string
  vendorId?: string
  vendorName?: string
  parentTransferId?: string
  reference?: string
  notes?: string
  legs: TransferLegDto[]
  childTransfers?: TransferDetailDto[]
}
