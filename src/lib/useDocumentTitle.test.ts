import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { titleForPath, useDocumentTitle } from './useDocumentTitle'

describe('titleForPath', () => {
  it('maps known routes to page titles', () => {
    expect(titleForPath('/')).toBe('Tokologue')
    expect(titleForPath('/auth')).toBe('Sign in · Tokologue')
    expect(titleForPath('/workspace')).toBe('Home · Tokologue')
    expect(titleForPath('/workspace/shops')).toBe('Shops · Tokologue')
    expect(titleForPath('/workspace/account')).toBe('Account · Tokologue')
    expect(titleForPath('/workspace/moderation')).toBe('Moderation · Tokologue')
    expect(titleForPath('/workspace/products')).toBe('Products · Tokologue')
    expect(titleForPath('/workspace/products/abc-123')).toBe('Products · Tokologue')
    expect(titleForPath('/shop/corner-shop')).toBe('Shop · Tokologue')
    expect(titleForPath('/shop/corner-shop/products/p1')).toBe('Product · Tokologue')
    expect(titleForPath('/no-such-page')).toBe('Page not found · Tokologue')
  })
})

describe('useDocumentTitle', () => {
  it('sets document.title and updates it when the title changes', () => {
    const { rerender } = renderHook(({ title }) => useDocumentTitle(title), {
      initialProps: { title: 'Products · Tokologue' },
    })
    expect(document.title).toBe('Products · Tokologue')

    rerender({ title: 'Shop · Tokologue' })
    expect(document.title).toBe('Shop · Tokologue')
  })
})
