import { Suspense, lazy, useEffect } from 'react'
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom'
import { useAuth } from './features/auth/auth-context'
import { AuthScreen } from './features/auth/AuthScreen'
import { AuthRoute } from './features/auth/AuthRoute'
import { ProtectedRoute } from './features/auth/ProtectedRoute'
import { ConfigurationNotice, LoadingScreen } from './features/auth/AuthStatus'
import { LegacyProductRedirect } from './features/products/LegacyProductRedirect'
import { useCurrentShop } from './features/shops/useCurrentShop'
import { BrandLoader } from './components/brand/BrandLoader'
import { SellerAccountGate } from './features/shops/SellerAccountGate'
import { HomePage } from './features/shops/HomePage'
import { ShopsPage } from './features/shops/ShopsPage'
import { AccountPage } from './features/shops/AccountPage'
import { SellerLayout } from './app/layouts/SellerLayout'
import { StorefrontLayout } from './app/layouts/StorefrontLayout'
import { AuthLayout } from './app/layouts/AuthLayout'
import { NotFoundPage } from './app/NotFoundPage'
import { titleForPath, useDocumentTitle } from './lib/useDocumentTitle'
import { RouteProgress } from './components/feedback/RouteProgress'
import { ToastProvider } from './components/feedback/ToastProvider'
import { CartProvider } from './features/cart/cartContext'

// Route-level code splitting: heavy seller/public pages load on demand.
const DiscoverPage = lazy(() => import('./features/discovery/DiscoverPage').then((m) => ({ default: m.DiscoverPage })))
const PublicShopPage = lazy(() => import('./features/shops/PublicShopPage').then((m) => ({ default: m.PublicShopPage })))
const PublicProductPage = lazy(() => import('./features/products/PublicProductPage').then((m) => ({ default: m.PublicProductPage })))
const CartPage = lazy(() => import('./features/cart/CartPage').then((m) => ({ default: m.CartPage })))
const CheckoutPage = lazy(() => import('./features/checkout/CheckoutPage').then((m) => ({ default: m.CheckoutPage })))
const OrderConfirmationPage = lazy(() => import('./features/orders/OrderConfirmationPage').then((m) => ({ default: m.OrderConfirmationPage })))
const ProductCataloguePage = lazy(() => import('./features/products/ProductCataloguePage').then((m) => ({ default: m.ProductCataloguePage })))
const ProductDetailPage = lazy(() => import('./features/products/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage })))
const ProductIndexRedirect = lazy(() => import('./features/products/ProductDetailPage').then((m) => ({ default: m.ProductIndexRedirect })))
const ProductDetailsTab = lazy(() => import('./features/products/ProductDetailsTab').then((m) => ({ default: m.ProductDetailsTab })))
const ProductPhotosTab = lazy(() => import('./features/products/ProductTabSections').then((m) => ({ default: m.ProductPhotosTab })))
const ProductOptionsTab = lazy(() => import('./features/products/ProductTabSections').then((m) => ({ default: m.ProductOptionsTab })))
const ProductInventoryTab = lazy(() => import('./features/products/ProductTabSections').then((m) => ({ default: m.ProductInventoryTab })))
const ProductVisibilityTab = lazy(() => import('./features/products/ProductTabSections').then((m) => ({ default: m.ProductVisibilityTab })))
const ShopPage = lazy(() => import('./features/shops/ShopPage').then((m) => ({ default: m.ShopPage })))
const ShopOverviewTab = lazy(() => import('./features/shops/ShopOverviewTab').then((m) => ({ default: m.ShopOverviewTab })))
const ShopDetailsTab = lazy(() => import('./features/shops/ShopDetailsTab').then((m) => ({ default: m.ShopDetailsTab })))
const ShopVisibilityTab = lazy(() => import('./features/shops/ShopVisibilityTab').then((m) => ({ default: m.ShopVisibilityTab })))
const ModerationPage = lazy(() => import('./features/shops/ModerationPage').then((m) => ({ default: m.ModerationPage })))
const SellerOrdersPage = lazy(() => import('./features/orders/SellerOrdersPage').then((m) => ({ default: m.SellerOrdersPage })))
const SellerOrderDetailPage = lazy(() => import('./features/orders/SellerOrderDetailPage').then((m) => ({ default: m.SellerOrderDetailPage })))
const TrackingPage = lazy(() => import('./features/tracking/TrackingPage').then((m) => ({ default: m.TrackingPage })))
const BillingPage = lazy(() => import('./features/subscriptions/BillingPage').then((m) => ({ default: m.BillingPage })))
const SalesPage = lazy(() => import('./features/subscriptions/SalesPage').then((m) => ({ default: m.SalesPage })))
const NotificationsPage = lazy(() => import('./features/subscriptions/NotificationsPage').then((m) => ({ default: m.NotificationsPage })))

export default function App() {
  const { status } = useAuth()

  if (status === 'loading') {
    return <LoadingScreen />
  }

  if (status === 'unconfigured') {
    return <ConfigurationNotice />
  }

  return (
    <ToastProvider>
      <CartProvider>
        <RouteChangeHandler />
        <RouteProgress />
        <Suspense fallback={<BrandLoader inline />}>
        <Routes>
          <Route element={<StorefrontLayout />}>
            <Route path="/discover" element={<DiscoverPage />} />
            <Route path="/shop/:slug/products/:productId" element={<PublicProductPage />} />
            <Route path="/shop/:slug" element={<PublicShopPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/order/confirmation" element={<OrderConfirmationPage />} />
            <Route path="/track/:token" element={<TrackingPage />} />
          </Route>
        <Route element={<AuthLayout />}>
          <Route element={<AuthRoute />}>
            <Route path="/auth" element={<AuthScreen />} />
          </Route>
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route
            element={
              <SellerAccountGate>
                <SellerLayout />
              </SellerAccountGate>
            }
          >
            <Route path="/workspace" element={<HomePage />} />
            <Route path="/workspace/shops" element={<ShopsPage />} />
            <Route path="/workspace/shops/:shopId" element={<ShopPage />}>
              <Route index element={<ShopOverviewTab />} />
              <Route path="products" element={<ProductCataloguePage />} />
              <Route path="orders" element={<SellerOrdersPage />} />
              <Route path="details" element={<ShopDetailsTab />} />
              <Route path="visibility" element={<ShopVisibilityTab />} />
            </Route>
            <Route path="/workspace/shops/:shopId/products/:productId" element={<ProductDetailPage />}>
              <Route index element={<ProductIndexRedirect />} />
              <Route path="details" element={<ProductDetailsTab />} />
              <Route path="photos" element={<ProductPhotosTab />} />
              <Route path="options" element={<ProductOptionsTab />} />
              <Route path="inventory" element={<ProductInventoryTab />} />
              <Route path="visibility" element={<ProductVisibilityTab />} />
            </Route>
            <Route path="/workspace/shops/:shopId/orders/:orderId" element={<SellerOrderDetailPage />} />
            <Route path="/workspace/products" element={<AllProductsRedirect />} />
            <Route path="/workspace/products/:productId" element={<LegacyProductRedirect />} />
            <Route path="/workspace/orders" element={<SellerOrdersPage />} />
            <Route path="/workspace/account" element={<AccountPage />} />
            <Route path="/workspace/billing" element={<BillingPage />} />
            <Route path="/workspace/sales" element={<SalesPage />} />
        <Route path="/workspace/notifications" element={<NotificationsPage />} />
            <Route path="/workspace/moderation" element={<ModerationPage />} />
          </Route>
        </Route>
        <Route path="/" element={<IndexRedirect />} />
        <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </CartProvider>
    </ToastProvider>
  )
}

function RouteChangeHandler() {
  const { pathname } = useLocation()
  useDocumentTitle(titleForPath(pathname))

  useEffect(() => {
    window.scrollTo(0, 0)
    const main = document.querySelector('main')
    if (main) {
      main.scrollTop = 0
      if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1')
      main.focus({ preventScroll: true })
    }
  }, [pathname])

  return null
}

function IndexRedirect() {
  const { status } = useAuth()
  return <Navigate to={status === 'signed-in' ? '/workspace' : '/discover'} replace />
}

/**
 * `/workspace/products` is the all-products entry point. The old
 * `?shopId=` form keeps working; otherwise the current shop's products open.
 */
function AllProductsRedirect() {
  const [searchParams] = useSearchParams()
  const requestedShopId = searchParams.get('shopId') ?? ''
  const { shopId, isLoading } = useCurrentShop()

  if (requestedShopId) {
    return <Navigate to={`/workspace/shops/${requestedShopId}/products`} replace />
  }
  if (isLoading) {
    return <BrandLoader inline />
  }
  if (shopId) {
    return <Navigate to={`/workspace/shops/${shopId}/products`} replace />
  }
  return <Navigate to="/workspace/shops" replace />
}

