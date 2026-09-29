/**
 * Magic-byte / file-signature checks for upload hardening.
 * Returns detected MIME or null if unknown.
 */
export function detectMimeFromBuffer(buffer: Buffer): string | null {
  if (!buffer?.length) return null

  // JPEG
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg'
  }
  // PNG
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png'
  }
  // GIF
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'GIF8') {
    return 'image/gif'
  }
  // WEBP (RIFF....WEBP)
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp'
  }
  // PDF
  if (buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-') {
    return 'application/pdf'
  }
  // ZIP-based (xlsx, docx) — PK
  if (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07)) {
    return 'application/zip'
  }
  // OLE compound (xls, doc) — D0 CF 11 E0
  if (
    buffer.length >= 4 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  ) {
    return 'application/x-cfb'
  }

  // CSV / plain text: allow if mostly printable
  const sample = buffer.subarray(0, Math.min(512, buffer.length))
  let printable = 0
  for (const b of sample) {
    if (b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b < 0x7f) || b >= 0x80) {
      printable++
    }
  }
  if (printable / sample.length >= 0.9) {
    return 'text/plain'
  }

  return null
}

const COMPATIBLE: Record<string, Set<string>> = {
  'image/jpeg': new Set(['image/jpeg']),
  'image/png': new Set(['image/png']),
  'image/gif': new Set(['image/gif']),
  'image/webp': new Set(['image/webp']),
  'application/pdf': new Set(['application/pdf']),
  'text/csv': new Set(['text/plain', 'text/csv']),
  'application/csv': new Set(['text/plain', 'text/csv', 'application/csv']),
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': new Set([
    'application/zip',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ]),
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': new Set([
    'application/zip',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ]),
  'application/vnd.ms-excel': new Set(['application/x-cfb', 'application/vnd.ms-excel']),
  'application/msword': new Set(['application/x-cfb', 'application/msword']),
}

export function mimeMatchesMagic(declaredMime: string, buffer: Buffer): boolean {
  const detected = detectMimeFromBuffer(buffer)
  if (!detected) return false
  const allowed = COMPATIBLE[declaredMime]
  if (!allowed) return detected === declaredMime
  return allowed.has(detected)
}
