export const socialLinkFields = [
  { key: 'instagram', label: 'Instagram', placeholder: 'instagram.com/your-shop' },
  { key: 'whatsapp', label: 'WhatsApp', placeholder: '+254 712 345 678' },
  { key: 'twitter', label: 'Twitter / X', placeholder: 'x.com/your-shop' },
  { key: 'facebook', label: 'Facebook', placeholder: 'facebook.com/your-shop' },
  { key: 'tiktok', label: 'TikTok', placeholder: 'tiktok.com/@your-shop' },
  { key: 'website', label: 'Website', placeholder: 'https://your-shop.example' },
] as const

export type SocialLinkKey = (typeof socialLinkFields)[number]['key']
export type SocialLinks = Partial<Record<SocialLinkKey, string>>

export function normalizeSocialLinks(input: SocialLinks): SocialLinks {
  const result: SocialLinks = {}

  for (const { key } of socialLinkFields) {
    const raw = input[key]?.trim()
    if (!raw) continue

    if (key === 'whatsapp') {
      let phone = raw
      if (/^[a-z][a-z\d+.-]*:/i.test(raw)) {
        try {
          const url = new URL(raw)
          if (
            (url.protocol !== 'http:' && url.protocol !== 'https:') ||
            url.hostname.toLowerCase() !== 'wa.me' ||
            url.search ||
            url.hash
          ) {
            throw new Error('Enter a WhatsApp phone number or a safe wa.me link.')
          }
          phone = url.pathname.replace(/^\/+/, '')
        } catch (error) {
          if (error instanceof Error && error.message.startsWith('Enter a WhatsApp')) throw error
          throw new Error('Enter a WhatsApp phone number or a safe wa.me link.')
        }
      }
      if (!/^[+0-9(). -]+$/.test(phone)) {
        throw new Error('Enter a WhatsApp phone number using digits and common separators.')
      }
      const digits = phone.replace(/\D/g, '')
      if (digits.length < 7 || digits.length > 15) {
        throw new Error('WhatsApp numbers must contain between 7 and 15 digits.')
      }
      result[key] = digits
      continue
    }

    const candidate = /^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`
    let url: URL
    try {
      url = new URL(candidate)
    } catch {
      throw new Error(`Enter a valid ${socialLinkFields.find((field) => field.key === key)?.label} URL.`)
    }

    if (
      (url.protocol !== 'http:' && url.protocol !== 'https:') ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.hostname.includes(' ')
    ) {
      throw new Error('Social links must use a safe HTTP or HTTPS URL.')
    }

    result[key] = url.toString()
  }

  return result
}

export function getSocialLinkHref(key: string, value: string): string | null {
  if (key === 'whatsapp') {
    const digits = value.replace(/\D/g, '')
    return digits.length >= 7 && digits.length <= 15 ? `https://wa.me/${digits}` : null
  }

  try {
    const candidate = /^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`
    const url = new URL(candidate)
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.username || url.password ? null : url.toString()
      : null
  } catch {
    return null
  }
}
