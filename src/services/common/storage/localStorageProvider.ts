import { createReadStream, existsSync, mkdirSync, promises as fs } from 'node:fs'
import path from 'node:path'
import type { Readable } from 'node:stream'
import { env } from '../../../config/env.js'
import { NotFoundError } from '../../../shared/exceptions/AppError.js'
import type { StorageProvider, StoredObject } from './storageProvider.js'

export class LocalStorageProvider implements StorageProvider {
  readonly name = 'local' as const
  private readonly root: string

  constructor(rootDir = env.UPLOAD_DIR) {
    this.root = path.isAbsolute(rootDir) ? rootDir : path.resolve(process.cwd(), rootDir)
    if (!existsSync(this.root)) {
      mkdirSync(this.root, { recursive: true })
    }
  }

  private resolvePath(storageKey: string): string {
    const resolved = path.resolve(this.root, storageKey)
    const rootWithSep = this.root.endsWith(path.sep) ? this.root : `${this.root}${path.sep}`
    if (resolved !== this.root && !resolved.startsWith(rootWithSep)) {
      throw new NotFoundError('Invalid storage key')
    }
    return resolved
  }

  async save(buffer: Buffer, storedName: string, _mimeType: string): Promise<StoredObject> {
    const storageKey = storedName
    const fullPath = this.resolvePath(storageKey)
    await fs.mkdir(path.dirname(fullPath), { recursive: true })
    await fs.writeFile(fullPath, buffer)
    return {
      storageKey,
      storedName,
      sizeBytes: buffer.byteLength,
    }
  }

  async getStream(storageKey: string): Promise<Readable> {
    const fullPath = this.resolvePath(storageKey)
    if (!existsSync(fullPath)) {
      throw new NotFoundError('File not found in storage')
    }
    return createReadStream(fullPath)
  }

  async getBuffer(storageKey: string): Promise<Buffer> {
    const fullPath = this.resolvePath(storageKey)
    try {
      return await fs.readFile(fullPath)
    } catch {
      throw new NotFoundError('File not found in storage')
    }
  }

  async delete(storageKey: string): Promise<void> {
    const fullPath = this.resolvePath(storageKey)
    try {
      await fs.unlink(fullPath)
    } catch {
      // ignore missing files
    }
  }

  async exists(storageKey: string): Promise<boolean> {
    return existsSync(this.resolvePath(storageKey))
  }

  getRoot(): string {
    return this.root
  }
}

export const localStorageProvider = new LocalStorageProvider()
