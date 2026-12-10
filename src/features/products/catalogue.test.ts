import { describe, expect, it } from 'vitest'
import { formatVariantAttributes, parseVariantAttributes, slugifyCategoryName } from './catalogue'

describe('slugifyCategoryName', () => {
  it('builds lowercase hyphenated slugs', () => {
    expect(slugifyCategoryName('Home Goods')).toBe('home-goods')
    expect(slugifyCategoryName('  Fresh  Produce! ')).toBe('fresh-produce')
    expect(slugifyCategoryName('Phones & Tablets')).toBe('phones-tablets')
  })
})

describe('parseVariantAttributes', () => {
  it('parses colon and equals separators, one per line', () => {
    expect(parseVariantAttributes('Size: Large\nColour = Red')).toEqual({
      Size: 'Large',
      Colour: 'Red',
    })
  })

  it('rejects empty input, missing separators, and duplicates', () => {
    expect(() => parseVariantAttributes('')).toThrow()
    expect(() => parseVariantAttributes('Size Large')).toThrow()
    expect(() => parseVariantAttributes('Size: Large\nSize: Small')).toThrow()
    expect(() => parseVariantAttributes(': Large')).toThrow()
    expect(() => parseVariantAttributes('Size:')).toThrow()
  })

  it('rejects more than ten attributes', () => {
    const lines = Array.from({ length: 11 }, (_, index) => `Key${index}: Value`).join('\n')
    expect(() => parseVariantAttributes(lines)).toThrow()
  })

  it('round-trips through formatVariantAttributes', () => {
    const attributes = { Size: 'Large', Colour: 'Red' }
    expect(parseVariantAttributes(formatVariantAttributes(attributes))).toEqual(attributes)
  })
})
