import { describe, expect, it } from 'vitest'
import { formatKes, kesInputValue, parseKesToMinor } from './money'

describe('parseKesToMinor', () => {
  it('parses whole and fractional KES amounts into minor units', () => {
    expect(parseKesToMinor('1250')).toBe(125000)
    expect(parseKesToMinor('1,250.50')).toBe(125050)
    expect(parseKesToMinor('99.9')).toBe(9990)
    expect(parseKesToMinor('0.05')).toBe(5)
    expect(parseKesToMinor('0')).toBe(0)
  })

  it('accepts a KES/KSh prefix', () => {
    expect(parseKesToMinor('KES 99.9')).toBe(9990)
    expect(parseKesToMinor('ksh250')).toBe(25000)
  })

  it('rejects invalid amounts instead of guessing', () => {
    expect(() => parseKesToMinor('')).toThrow()
    expect(() => parseKesToMinor('abc')).toThrow()
    expect(() => parseKesToMinor('-10')).toThrow()
    expect(() => parseKesToMinor('10.505')).toThrow()
    expect(() => parseKesToMinor('1.2.3')).toThrow()
    expect(() => parseKesToMinor('99999999999999999999')).toThrow()
  })
})

describe('formatKes', () => {
  it('formats minor units with thousands grouping and two decimals', () => {
    expect(formatKes(0)).toBe('KES 0.00')
    expect(formatKes(5)).toBe('KES 0.05')
    expect(formatKes(125050)).toBe('KES 1,250.50')
    expect(formatKes(100000000)).toBe('KES 1,000,000.00')
  })

  it('rejects negative or fractional minor units', () => {
    expect(() => formatKes(-1)).toThrow()
    expect(() => formatKes(10.5)).toThrow()
  })
})

describe('kesInputValue', () => {
  it('renders minor units for form fields and round-trips through parseKesToMinor', () => {
    expect(kesInputValue(125050)).toBe('1250.50')
    expect(kesInputValue(0)).toBe('0.00')
    expect(kesInputValue(null)).toBe('')
    expect(kesInputValue(undefined)).toBe('')
    expect(parseKesToMinor(kesInputValue(9990))).toBe(9990)
  })
})
