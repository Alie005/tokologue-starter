import { describe, expect, it } from 'vitest'
import { buildPublicShopUrl, normalizeBasePath } from './publicShopUrl'

describe('buildPublicShopUrl', () => {
  it('builds a local public shop URL', () => {
    expect(buildPublicShopUrl('corner-shop', 'http://localhost:5173')).toBe(
      'http://localhost:5173/shop/corner-shop',
    )
  })

  it('normalizes a GitHub Pages base path and encodes the slug', () => {
    expect(
      buildPublicShopUrl(
        'corner-shop',
        'https://example.github.io',
        '/tokologue/',
      ),
    ).toBe('https://example.github.io/tokologue/shop/corner-shop')

    expect(
      buildPublicShopUrl(
        'corner shop',
        'https://example.github.io',
        '/tokologue',
      ),
    ).toBe('https://example.github.io/tokologue/shop/corner%20shop')
  })

  it('normalizes trailing slashes in the base path', () => {
    expect(normalizeBasePath('/tokologue')).toBe('/tokologue/')
    expect(normalizeBasePath('/tokologue/')).toBe('/tokologue/')
    expect(normalizeBasePath('/')).toBe('/')
  })
})
