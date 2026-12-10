interface DbErrorLike {
  code?: string
  message?: string
}

export function getProductErrorMessage(
  error: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  const dbError = (error ?? {}) as DbErrorLike
  const message = typeof dbError.message === 'string' ? dbError.message : ''
  const code = typeof dbError.code === 'string' ? dbError.code : ''

  if (code === '42501' || message.toLowerCase().includes('row-level security')) {
    return 'You do not have permission to do that for this shop.'
  }
  if (code === 'P0002') {
    return 'That product was not found, or you do not have permission to access it.'
  }
  if (code === '23505') {
    return 'That name, slug, SKU, or image is already in use. Choose a different value.'
  }
  if (code === '23514') {
    if (message.toLowerCase().includes('eight images')) {
      return 'A product can have at most eight images.'
    }
    if (message.toLowerCase().includes('extension')) {
      return 'The image file extension must match its actual image type.'
    }
    return 'That image or product detail did not pass validation. Check the file and values, then try again.'
  }
  if (code === '23503') {
    return 'A linked shop, category, or product could not be found. Refresh and try again.'
  }
  if (code === '22023') {
    return 'That search, filter, or sort option is not valid.'
  }
  if (code === 'P0001' && message) {
    return message
  }
  if (error instanceof Error && error.message) {
    return error.message
  }
  return fallback
}
