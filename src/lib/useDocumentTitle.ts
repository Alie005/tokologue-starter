import { useEffect } from 'react'

const DEFAULT_TITLE = 'Tokologue'

/** Map a router pathname to the document title shown for that page. */
export function titleForPath(pathname: string): string {
  if (pathname === '/discover') return 'Discover · Tokologue'
  if (pathname === '/cart') return 'Cart · Tokologue'
  if (pathname === '/checkout') return 'Checkout · Tokologue'
  if (pathname === '/order/confirmation') return 'Order confirmation · Tokologue'
  if (pathname.startsWith('/track/')) return 'Order tracking · Tokologue'
  if (pathname === '/auth') return 'Sign in · Tokologue'
  if (pathname === '/workspace') return 'Home · Tokologue'
  if (pathname === '/workspace/shops') return 'Shops · Tokologue'
  if (pathname === '/workspace/account') return 'Account · Tokologue'
  if (pathname === '/workspace/billing') return 'Billing · Tokologue'
  if (pathname === '/workspace/sales') return 'Sales records · Tokologue'
  if (pathname === '/workspace/notifications') return 'Notifications · Tokologue'
  if (pathname === '/workspace/moderation') return 'Moderation · Tokologue'
  if (pathname.includes('/orders')) {
    return pathname.endsWith('/orders') ? 'Orders · Tokologue' : 'Order · Tokologue'
  }
  if (pathname === '/workspace/products' || pathname.startsWith('/workspace/products/')) {
    return 'Products · Tokologue'
  }
  if (pathname.startsWith('/shop/') && pathname.includes('/products/')) {
    return 'Product · Tokologue'
  }
  if (pathname.startsWith('/shop/')) return 'Shop · Tokologue'
  if (pathname === '/') return DEFAULT_TITLE
  return 'Page not found · Tokologue'
}

/** Keep document.title in sync with the given page title. */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title
  }, [title])
}
