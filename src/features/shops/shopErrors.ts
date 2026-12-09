interface ErrorDetails {
  code?: string
  message?: string
  status?: number
}

function getErrorDetails(error: unknown): ErrorDetails {
  if (typeof error !== 'object' || error === null) {
    return {}
  }

  const candidate = error as Record<string, unknown>
  return {
    code: typeof candidate.code === 'string' ? candidate.code : undefined,
    message: typeof candidate.message === 'string' ? candidate.message : undefined,
    status: typeof candidate.status === 'number' ? candidate.status : undefined,
  }
}

export function getShopErrorMessage(
  error: unknown,
  action: 'create' | 'edit' | 'find' | 'publish',
): string {
  const details = getErrorDetails(error)

  if (details.status === 401 || details.code === 'PGRST301') {
    return 'Your session has expired. Sign in again, then retry.'
  }
  if (details.status === 403 || details.code === '42501') {
    if (action === 'find') {
      return "Shop not found or you don't have access."
    }
    if (action === 'publish') {
      return 'You do not have permission to publish this shop.'
    }
    return action === 'edit'
      ? 'You do not have permission to edit this shop.'
      : 'You do not have permission to create a shop under this seller account.'
  }
  if (details.code === 'PGRST116') {
    if (action === 'find') {
      return "Shop not found or you don't have access."
    }
    if (action === 'publish') {
      return 'This shop was not found or is no longer available to publish.'
    }
    return 'This shop was not found or you do not have permission to edit it.'
  }
  if (details.code === '23502' || details.code === '23514') {
    return 'Enter a valid shop name.'
  }
  if (details.code === '23505') {
    return 'A unique public URL could not be assigned. Please try again.'
  }

  const actionLabel = action === 'find' ? 'find' : action
  return details.message ?? `Could not ${actionLabel} the shop. Please try again.`
}
