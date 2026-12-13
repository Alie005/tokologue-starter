import type { CartItem } from './types'

export function cartLineLabel(item: CartItem): string {
  if (!item.variantName) return item.title
  const attrs = Object.entries(item.variantAttributes)
    .map(([key, value]) => `${key}: ${value}`)
    .join(', ')
  return attrs ? `${item.title} — ${item.variantName} (${attrs})` : `${item.title} — ${item.variantName}`
}

export function makeIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  const hex = (length: number) =>
    Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join('')
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${hex(4)}-${hex(12)}`
}

export function normalizeWhatsAppInput(value: string): string {
  return value.trim().replace(/[\s()-]/g, '')
}

/**
 * Validate and normalize a WhatsApp number. Mirrors the backend
 * `normalize_whatsapp_number` rules exactly:
 * - Kenyan local `07…`/`01…` (10 digits) -> `+254…`
 * - Kenyan `2547…`/`2541…` (12 digits) -> `+254…`
 * - International `+…` E.164 (8–15 digits, first digit non-zero)
 * - International `00…` prefix -> `+…`
 * Anything else returns null.
 */
export function normalizeWhatsAppNumber(value: string): string | null {
  const cleaned = normalizeWhatsAppInput(value)
  if (/^0[17]\d{8}$/.test(cleaned)) return `+254${cleaned.slice(1)}`
  if (/^254[17]\d{8}$/.test(cleaned)) return `+${cleaned}`
  if (/^\+254[17]\d{8}$/.test(cleaned)) return cleaned
  if (/^00[1-9]\d{7,12}$/.test(cleaned)) return `+${cleaned.slice(2)}`
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) return cleaned
  return null
}

export function isPlausibleWhatsAppNumber(value: string): boolean {
  return normalizeWhatsAppNumber(value) !== null
}
