export function buildPublicShopUrl(
  slug: string,
  origin = window.location.origin,
  baseUrl = import.meta.env.BASE_URL,
): string {
  const normalizedSlug = encodeURIComponent(slug.trim())
  const basePath = normalizeBasePath(baseUrl)
  return `${origin.replace(/\/+$/, '')}${basePath}shop/${normalizedSlug}`
}

export function normalizeBasePath(baseUrl: string): string {
  if (!baseUrl || baseUrl === '/') {
    return '/'
  }
  const withLeadingSlash = baseUrl.startsWith('/') ? baseUrl : `/${baseUrl}`
  const withoutTrailingSlashes = withLeadingSlash.replace(/\/+$/, '')
  return `${withoutTrailingSlashes}/`
}
