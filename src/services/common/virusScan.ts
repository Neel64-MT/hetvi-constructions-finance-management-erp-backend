import { env } from '../../config/env.js'

export type ScanMeta = {
  originalName?: string
  mimeType?: string
  sizeBytes?: number
}

/**
 * Virus / malware scan integration point.
 * Default is a no-op. When VIRUS_SCAN_ENABLED=true, replace or extend this
 * to call ClamAV / cloud scanner. Throws ValidationAppError on detection.
 */
export async function scanUploadedBuffer(_buffer: Buffer, _meta?: ScanMeta): Promise<void> {
  if (!env.VIRUS_SCAN_ENABLED) return
  // Reserved: wire ClamAV or external scanner here.
  // throw new ValidationAppError('Malware detected', [{ field: 'file', message: '...' }])
}
