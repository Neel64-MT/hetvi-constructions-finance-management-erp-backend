import { describe, expect, it } from 'vitest'
import { detectMimeFromBuffer, mimeMatchesMagic } from '../../src/services/common/fileMagic.js'

describe('fileMagic', () => {
  it('detects JPEG', () => {
    const buf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    expect(detectMimeFromBuffer(buf)).toBe('image/jpeg')
    expect(mimeMatchesMagic('image/jpeg', buf)).toBe(true)
  })

  it('detects PNG', () => {
    const buf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(detectMimeFromBuffer(buf)).toBe('image/png')
  })

  it('detects PDF', () => {
    const buf = Buffer.from('%PDF-1.4 hello')
    expect(detectMimeFromBuffer(buf)).toBe('application/pdf')
  })

  it('rejects mismatched magic', () => {
    const buf = Buffer.from('%PDF-1.4')
    expect(mimeMatchesMagic('image/png', buf)).toBe(false)
  })
})
