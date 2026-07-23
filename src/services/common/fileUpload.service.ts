import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import type { Request } from 'express'
import { env } from '../../config/env.js'
import { ROLE_CODES, PERMISSIONS } from '../../constants/permissions.js'
import { AuditAction } from '../../enums/auditAction.enum.js'
import { storedFileRepository } from '../../repositories/storedFile.repository.js'
import { logCommonAudit } from '../../shared/audit/auditCommon.js'
import { AuthorizationError, ValidationAppError, NotFoundError } from '../../shared/exceptions/AppError.js'
import { logActivity } from './activity/activityLog.service.js'
import { mimeMatchesMagic } from './fileMagic.js'
import { localStorageProvider } from './storage/localStorageProvider.js'
import type { StorageProvider } from './storage/storageProvider.js'
import { scanUploadedBuffer } from './virusScan.js'

export const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
])

export const IMPORT_MIME_TYPES = new Set([
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
])

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'text/csv': '.csv',
  'application/csv': '.csv',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
}

export type UploadedFileInput = {
  originalname: string
  mimetype: string
  size: number
  buffer: Buffer
}

function sanitizeOriginalName(name: string): string {
  return path.basename(name).replace(/[^\w.\- ()[\]]+/g, '_').slice(0, 512)
}

function secureStoredName(mimeType: string): string {
  const ext = EXT_BY_MIME[mimeType] ?? (path.extname(mimeType) || '')
  return `${randomUUID()}${ext}`
}

export class FileUploadService {
  constructor(private readonly storage: StorageProvider = localStorageProvider) {}

  validateFile(file: UploadedFileInput, allowedMimes: Set<string> = ALLOWED_MIME_TYPES): void {
    if (!file?.buffer?.length) {
      throw new ValidationAppError('File is required', [{ field: 'file', message: 'File is required' }])
    }
    if (file.size > env.UPLOAD_MAX_BYTES) {
      const maxMb = Math.round(env.UPLOAD_MAX_BYTES / (1024 * 1024))
      throw new ValidationAppError('File exceeds maximum allowed size', [
        { field: 'file', message: `Max size is ${maxMb} MB` },
      ])
    }
    if (!allowedMimes.has(file.mimetype)) {
      throw new ValidationAppError('Unsupported file type', [
        { field: 'file', message: `MIME type ${file.mimetype} is not allowed` },
      ])
    }
    if (!mimeMatchesMagic(file.mimetype, file.buffer)) {
      throw new ValidationAppError('File content does not match declared type', [
        { field: 'file', message: 'Magic-byte check failed for declared MIME type' },
      ])
    }
  }

  async upload(file: UploadedFileInput, req?: Request, module?: string) {
    try {
      this.validateFile(file)
      await scanUploadedBuffer(file.buffer, {
        originalName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
      })
    } catch (err) {
      await logCommonAudit(req, AuditAction.FILES_UPLOAD_FAILED, 'StoredFile', undefined, {
        reason: err instanceof Error ? err.message : 'upload_validation_failed',
        mimeType: file?.mimetype,
      })
      throw err
    }

    const originalName = sanitizeOriginalName(file.originalname || 'upload')
    const storedName = secureStoredName(file.mimetype)
    const checksum = createHash('sha256').update(file.buffer).digest('hex')
    const saved = await this.storage.save(file.buffer, storedName, file.mimetype)

    const record = await storedFileRepository.create({
      originalName,
      storedName: saved.storedName,
      mimeType: file.mimetype,
      sizeBytes: saved.sizeBytes,
      storageProvider: this.storage.name,
      storageKey: saved.storageKey,
      checksum,
      uploadedById: req?.user?.id,
      module,
    })

    await logCommonAudit(req, AuditAction.FILES_UPLOAD, 'StoredFile', record.id, {
      originalName,
      mimeType: file.mimetype,
      sizeBytes: saved.sizeBytes,
    })
    await logActivity({
      req,
      category: 'user',
      action: 'files.upload',
      module: module ?? 'files',
      resourceType: 'StoredFile',
      resourceId: record.id,
      message: `Uploaded file ${originalName}`,
    })

    return this.mapFile(record)
  }

  async getMeta(id: string) {
    const row = await storedFileRepository.findById(id)
    if (!row) throw new NotFoundError('File not found')
    return this.mapFile(row)
  }

  async getDownload(id: string) {
    const row = await storedFileRepository.findById(id)
    if (!row) throw new NotFoundError('File not found')
    const stream = await this.storage.getStream(row.storageKey)
    return { file: this.mapFile(row), stream }
  }

  async remove(id: string, req?: Request) {
    const row = await storedFileRepository.findById(id)
    if (!row) throw new NotFoundError('File not found')

    const actorId = req?.user?.id
    const isUploader = Boolean(actorId && row.uploadedById === actorId)
    const isAdmin = Boolean(req?.user?.roles?.includes(ROLE_CODES.ADMIN))
    const canManageAuth = Boolean(req?.user?.permissions?.includes(PERMISSIONS.AUTH_MANAGE))
    if (!isUploader && !isAdmin && !canManageAuth) {
      throw new AuthorizationError('You can only delete files you uploaded')
    }

    await storedFileRepository.softDelete(id)
    await this.storage.delete(row.storageKey)
    await logCommonAudit(req, AuditAction.FILES_DELETE, 'StoredFile', id, {
      originalName: row.originalName,
    })
    await logActivity({
      req,
      category: 'user',
      action: 'files.delete',
      module: 'files',
      resourceType: 'StoredFile',
      resourceId: id,
      message: `Deleted file ${row.originalName}`,
    })
    return { id }
  }

  mapFile(row: {
    id: string
    originalName: string
    storedName: string
    mimeType: string
    sizeBytes: number
    storageProvider: string
    storageKey: string
    checksum: string | null
    uploadedById: string | null
    module: string | null
    createdAt: Date
  }) {
    return {
      id: row.id,
      originalName: row.originalName,
      storedName: row.storedName,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      storageProvider: row.storageProvider,
      storageKey: row.storageKey,
      checksum: row.checksum,
      uploadedById: row.uploadedById,
      module: row.module,
      createdAt: row.createdAt.toISOString(),
    }
  }
}

export const fileUploadService = new FileUploadService()
