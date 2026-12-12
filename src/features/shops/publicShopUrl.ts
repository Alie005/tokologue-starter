export function publicShopPath(slug: string): string {
  return `/shop/${encodeURIComponent(slug.trim())}`
}

export function publicProductPath(slug: string, productId: string): string {
  return `${publicShopPath(slug)}/products/${encodeURIComponent(productId.trim())}`
}

export function buildPublicShopUrl(
  slug: string,
  origin = window.location.origin,
  baseUrl = import.meta.env.BASE_URL,
): string {
  const basePath = normalizeBasePath(baseUrl)
  return `${origin.replace(/\/+$/, '')}${basePath}${publicShopPath(slug).replace(/^\//, '')}`
}

export function buildPublicProductUrl(
  slug: string,
  productId: string,
  origin = window.location.origin,
  baseUrl = import.meta.env.BASE_URL,
): string {
  const basePath = normalizeBasePath(baseUrl)
  return `${origin.replace(/\/+$/, '')}${basePath}${publicProductPath(slug, productId).replace(/^\//, '')}`
}

export function normalizeBasePath(baseUrl: string): string {
  if (!baseUrl || baseUrl === '/') {
    return '/'
  }
  const withLeadingSlash = baseUrl.startsWith('/') ? baseUrl : `/${baseUrl}`
  const withoutTrailingSlashes = withLeadingSlash.replace(/\/+$/, '')
  return `${withoutTrailingSlashes}/`
}
