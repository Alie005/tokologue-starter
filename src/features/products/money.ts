const MAX_MINOR = BigInt(Number.MAX_SAFE_INTEGER)

/**
 * Parse a seller-entered KES amount such as "1250", "1,250.50" or "KES 99.9"
 * into integer minor units (cents). String/BigInt parsing only -- never
 * floating-point arithmetic.
 */
export function parseKesToMinor(input: string): number {
  const cleaned = input.trim().replace(/^(kes|ksh)\s*/i, '').replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error('Enter a valid KES price, for example 1250 or 1,250.50.')
  }
  const [whole, fraction = ''] = cleaned.split('.')
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0') || '0')
  if (minor > MAX_MINOR) {
    throw new Error('That price is too large.')
  }
  return Number(minor)
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** Format integer KES minor units as "KES 1,234.56" using string slicing. */
export function formatKes(priceMinor: number): string {
  if (!Number.isInteger(priceMinor) || priceMinor < 0) {
    throw new Error('Price must be a non-negative whole number of cents.')
  }
  const digits = String(priceMinor).padStart(3, '0')
  const whole = groupThousands(digits.slice(0, -2))
  const fraction = digits.slice(-2)
  return `KES ${whole}.${fraction}`
}

/** Inverse of formatKes for form fields: minor units -> "1234.56". */
export function kesInputValue(priceMinor: number | null | undefined): string {
  if (priceMinor === null || priceMinor === undefined) {
    return ''
  }
  if (!Number.isInteger(priceMinor) || priceMinor < 0) {
    return ''
  }
  const digits = String(priceMinor).padStart(3, '0')
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`
}
