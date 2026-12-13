import { describe, expect, it } from 'vitest'
import { normalizeWhatsAppNumber } from './cart'

describe('normalizeWhatsAppNumber', () => {
  it('normalizes Kenyan 07 numbers to +254', () => {
    expect(normalizeWhatsAppNumber('0795436036')).toBe('+254795436036')
    expect(normalizeWhatsAppNumber('0712345678')).toBe('+254712345678')
  })

  it('normalizes Kenyan 01 numbers to +254', () => {
    expect(normalizeWhatsAppNumber('0112889665')).toBe('+254112889665')
    expect(normalizeWhatsAppNumber('0112345678')).toBe('+254112345678')
  })

  it('accepts Kenyan numbers with the 254 country code', () => {
    expect(normalizeWhatsAppNumber('254712345678')).toBe('+254712345678')
    expect(normalizeWhatsAppNumber('+254712345678')).toBe('+254712345678')
    expect(normalizeWhatsAppNumber('+254 712 345 678')).toBe('+254712345678')
  })

  it('accepts valid international numbers', () => {
    expect(normalizeWhatsAppNumber('+14155552671')).toBe('+14155552671')
    expect(normalizeWhatsAppNumber('00441512345678')).toBe('+441512345678')
    expect(normalizeWhatsAppNumber('+2348012345678')).toBe('+2348012345678')
  })

  it('rejects incomplete numbers', () => {
    expect(normalizeWhatsAppNumber('071234567')).toBeNull()
    expect(normalizeWhatsAppNumber('+254712')).toBeNull()
    expect(normalizeWhatsAppNumber('+1234567')).toBeNull()
    expect(normalizeWhatsAppNumber('')).toBeNull()
  })

  it('rejects malformed and impossible numbers', () => {
    expect(normalizeWhatsAppNumber('invalid')).toBeNull()
    expect(normalizeWhatsAppNumber('0201234567')).toBeNull()
    expect(normalizeWhatsAppNumber('712345678')).toBeNull()
    expect(normalizeWhatsAppNumber('+0123456789')).toBeNull()
    expect(normalizeWhatsAppNumber('079543603612345678')).toBeNull()
  })
})
