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

export function isPlausibleWhatsAppNumber(value: string): boolean {
  const normalized = normalizeWhatsAppInput(value)
  return /^\+?[1-9]\d{7,14}$/.test(normalized)
}
