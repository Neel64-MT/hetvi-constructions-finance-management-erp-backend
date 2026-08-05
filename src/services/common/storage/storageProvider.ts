import type { Readable } from 'node:stream'

export type StoredObject = {
  storageKey: string
  storedName: string
  sizeBytes: number
}

export interface StorageProvider {
  readonly name: 'local' | 's3'
  save(buffer: Buffer, storedName: string, mimeType: string): Promise<StoredObject>
  getStream(storageKey: string): Promise<Readable>
  getBuffer(storageKey: string): Promise<Buffer>
  delete(storageKey: string): Promise<void>
  exists(storageKey: string): Promise<boolean>
}
