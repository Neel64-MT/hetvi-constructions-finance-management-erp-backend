/**
 * Future S3 adapter stub. Implement with AWS SDK when cloud storage is enabled.
 * Keeps StorageProvider interface stable for FileUploadService.
 */
import type { Readable } from 'node:stream'
import { AppError } from '../../../shared/exceptions/AppError.js'
import { ERROR_CODES } from '../../../constants/errorCodes.js'
import type { StorageProvider, StoredObject } from './storageProvider.js'

export class S3StorageProvider implements StorageProvider {
  readonly name = 's3' as const

  async save(_buffer: Buffer, _storedName: string, _mimeType: string): Promise<StoredObject> {
    throw new AppError('S3 storage is not configured', 501, ERROR_CODES.BUSINESS_RULE)
  }

  async getStream(_storageKey: string): Promise<Readable> {
    throw new AppError('S3 storage is not configured', 501, ERROR_CODES.BUSINESS_RULE)
  }

  async getBuffer(_storageKey: string): Promise<Buffer> {
    throw new AppError('S3 storage is not configured', 501, ERROR_CODES.BUSINESS_RULE)
  }

  async delete(_storageKey: string): Promise<void> {
    throw new AppError('S3 storage is not configured', 501, ERROR_CODES.BUSINESS_RULE)
  }

  async exists(_storageKey: string): Promise<boolean> {
    return false
  }
}
