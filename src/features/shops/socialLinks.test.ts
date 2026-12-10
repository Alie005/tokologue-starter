import { describe, expect, it } from 'vitest'
import { getSocialLinkHref, normalizeSocialLinks } from './socialLinks'

describe('shop social links', () => {
  it('normalizes all supported platform URLs', () => {
    expect(normalizeSocialLinks({
      instagram: 'instagram.com/shop',
      twitter: 'https://x.com/shop',
      facebook: 'facebook.com/shop',
      tiktok: 'tiktok.com/@shop',
      website: 'https://shop.example/path',
    })).toEqual({
      instagram: 'https://instagram.com/shop',
      twitter: 'https://x.com/shop',
      facebook: 'https://facebook.com/shop',
      tiktok: 'https://tiktok.com/@shop',
      website: 'https://shop.example/path',
    })
  })

  it('normalizes a formatted WhatsApp phone number to digits and a safe wa.me URL', () => {
    const links = normalizeSocialLinks({ whatsapp: '+254 (712) 345-678' })
    expect(links.whatsapp).toBe('254712345678')
    expect(getSocialLinkHref('whatsapp', links.whatsapp ?? '')).toBe('https://wa.me/254712345678')
  })

  it('removes blank links and rejects unsafe protocols or malformed WhatsApp numbers', () => {
    expect(normalizeSocialLinks({ instagram: '  ' })).toEqual({})
    expect(() => normalizeSocialLinks({ website: 'javascript:alert(1)' })).toThrow(
      'Social links must use a safe HTTP or HTTPS URL.',
    )
    expect(() => normalizeSocialLinks({ website: 'https://seller:secret@example.com' })).toThrow(
      'Social links must use a safe HTTP or HTTPS URL.',
    )
    expect(() => normalizeSocialLinks({ whatsapp: '123' })).toThrow(
      'WhatsApp numbers must contain between 7 and 15 digits.',
    )
    expect(getSocialLinkHref('website', 'javascript:alert(1)')).toBeNull()
  })
})
