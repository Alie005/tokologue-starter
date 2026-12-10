import { describe, expect, it } from 'vitest'
import {
  MAX_IMAGE_BYTES,
  sniffImageType,
  validateImageFileMetadata,
} from './imageFiles'

function bytes(header: number[]): Uint8Array {
  return new Uint8Array(header)
}

describe('sniffImageType', () => {
  it('detects JPEG, PNG, and WebP from magic bytes', () => {
    expect(sniffImageType(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(
      sniffImageType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe('image/png')
    expect(
      sniffImageType(
        bytes([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
      ),
    ).toBe('image/webp')
  })

  it('returns null for non-image bytes', () => {
    expect(sniffImageType(bytes([0x25, 0x50, 0x44, 0x46]))).toBeNull()
    expect(sniffImageType(bytes([]))).toBeNull()
  })
})

describe('validateImageFileMetadata', () => {
  it('accepts a small JPEG file', () => {
    expect(
      validateImageFileMetadata({ name: 'photo.jpg', size: 1024, type: 'image/jpeg' }),
    ).toBeNull()
  })

  it('rejects empty files and files over 5 MB', () => {
    expect(
      validateImageFileMetadata({ name: 'photo.jpg', size: 0, type: 'image/jpeg' }),
    ).toContain('empty')
    expect(
      validateImageFileMetadata({
        name: 'photo.jpg',
        size: MAX_IMAGE_BYTES + 1,
        type: 'image/jpeg',
      }),
    ).toContain('larger than 5 MB')
  })

  it('rejects unsupported types and extension mismatches', () => {
    expect(
      validateImageFileMetadata({ name: 'anim.gif', size: 10, type: 'image/gif' }),
    ).toContain('not a JPEG, PNG, or WebP')
    expect(
      validateImageFileMetadata({ name: 'photo.png', size: 10, type: 'image/jpeg' }),
    ).toContain('does not match')
  })
})
