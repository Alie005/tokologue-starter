import { describe, expect, it } from 'vitest'
import { resolveCurrentShopId, shopSectionPath } from './useCurrentShop'

const shops = [{ id: 'shop-a' }, { id: 'shop-b' }]

describe('resolveCurrentShopId', () => {
  it('prefers the URL shop when it exists', () => {
    expect(resolveCurrentShopId('shop-b', 'shop-a', shops)).toBe('shop-b')
  })

  it('falls back to the last-used shop when there is no URL shop', () => {
    expect(resolveCurrentShopId(undefined, 'shop-b', shops)).toBe('shop-b')
  })

  it('falls back to the first shop when stored and URL ids are unknown', () => {
    expect(resolveCurrentShopId('missing', 'also-missing', shops)).toBe('shop-a')
    expect(resolveCurrentShopId(undefined, null, shops)).toBe('shop-a')
  })

  it('returns an empty string when there are no shops', () => {
    expect(resolveCurrentShopId('shop-a', 'shop-a', [])).toBe('')
  })
})

describe('shopSectionPath', () => {
  it('keeps the section when switching from a shop-scoped URL', () => {
    expect(shopSectionPath('/workspace/shops/a/products', 'b')).toBe('/workspace/shops/b/products')
    expect(shopSectionPath('/workspace/shops/a/products/p1', 'b')).toBe('/workspace/shops/b/products/p1')
    expect(shopSectionPath('/workspace/shops/a/details', 'b')).toBe('/workspace/shops/b/details')
    expect(shopSectionPath('/workspace/shops/a', 'b')).toBe('/workspace/shops/b')
  })

  it('sends the legacy products page to the shop products tab', () => {
    expect(shopSectionPath('/workspace/products', 'b')).toBe('/workspace/shops/b/products')
  })

  it('sends unscoped pages to the shop overview', () => {
    expect(shopSectionPath('/workspace', 'b')).toBe('/workspace/shops/b')
    expect(shopSectionPath('/workspace/shops', 'b')).toBe('/workspace/shops/b')
    expect(shopSectionPath('/workspace/account', 'b')).toBe('/workspace/shops/b')
  })
})
