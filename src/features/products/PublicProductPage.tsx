import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { Check, Copy, ImageOff, ShoppingBag } from 'lucide-react'
import { errorClasses } from '../auth/styles'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { useCart } from '../cart/cartContext'
import { buildPublicProductUrl } from '../shops/publicShopUrl'
import { PublicFulfillmentInfo } from '../shops/PublicFulfillmentInfo'
import { usePublicShop } from '../shops/useShops'
import { CataloguePagination } from './CataloguePagination'
import { formatKes } from './money'
import { publicAvailabilityLabel } from './inventory'
import { usePublicAvailability } from './useInventory'
import { getProductErrorMessage } from './productErrors'
import {
  usePublicCatalogue,
  usePublicProduct,
  usePublicProductImages,
  usePublicProductVariants,
  useSignedImageUrls,
} from './useProducts'

export function PublicProductPage() {
  const { slug = '', productId = '' } = useParams()
  const location = useLocation()
  const discoveryReturn = (location.state as { fromDiscovery?: unknown } | null)?.fromDiscovery
  const backLink =
    typeof discoveryReturn === 'string' && discoveryReturn.startsWith('/discover')
      ? { to: discoveryReturn, label: '← Back to discovery' }
      : { to: `/shop/${slug}`, label: '← Back to shop' }
  const productQuery = usePublicProduct(slug, productId)
  const imagesQuery = usePublicProductImages(slug, productId)
  const variantsQuery = usePublicProductVariants(slug, productId)
  const shopQuery = usePublicShop(slug)
  const availabilityQuery = usePublicAvailability(slug)
  const availabilityRows = availabilityQuery.data ?? []
  const productAvailability = availabilityRows.find(
    (row) => row.productId === productId && row.variantId === null,
  )
  const product = productQuery.data ?? null
  const images = imagesQuery.data ?? []
  const variants = variantsQuery.data ?? []
  const imageUrlsQuery = useSignedImageUrls(images.map((image) => image.storagePath))
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null)
  const [failedImagePaths, setFailedImagePaths] = useState<ReadonlySet<string>>(new Set())
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null)
  const [optionPage, setOptionPage] = useState(0)
  const OPTION_PAGE_SIZE = 3
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const productUrl = buildPublicProductUrl(slug, productId)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
  }, [])

  async function copyProductUrl() {
    try {
      await navigator.clipboard.writeText(productUrl)
      setCopyStatus('copied')
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopyStatus('idle'), 2200)
    } catch {
      setCopyStatus('error')
    }
  }


  const moreQuery = usePublicCatalogue(slug, { page: 0, pageSize: 5 })
  const moreProducts = (moreQuery.data?.products ?? []).filter((item) => item.id !== productId).slice(0, 4)
  const moreImageUrlsQuery = useSignedImageUrls(
    moreProducts.map((item) => item.primaryImagePath ?? '').filter(Boolean),
  )

  const selectedImage =
    images.find((image) => image.id === selectedImageId) ??
    images.find((image) => image.isPrimary) ??
    images[0] ??
    null

  const selectedVariant = variants.find((variant) => variant.id === selectedVariantId) ?? null
  const selectedVariantAvailability = selectedVariant
    ? availabilityRows.find((row) => row.variantId === selectedVariant.id)
    : undefined
  const effectiveAvailability = selectedVariant
    ? (selectedVariantAvailability ?? productAvailability)
    : productAvailability
  const availabilityLabel =
    publicAvailabilityLabel(selectedVariantAvailability) ?? publicAvailabilityLabel(productAvailability)
  const effectivePriceMinor = selectedVariant?.priceMinor ?? product?.priceMinor ?? 0
  const shop = shopQuery.data ?? null
  const { cart, addItem } = useCart()
  const [cartNotice, setCartNotice] = useState<string | null>(null)
  const [confirmReplace, setConfirmReplace] = useState(false)

  function handleAddToCart(options?: { replace?: boolean }) {
    if (!product || !shop) return
    if (variants.length > 0 && !selectedVariant) {
      setCartNotice('Select an option before adding this product to your cart.')
      return
    }
    const availability = variants.length > 0 ? effectiveAvailability : productAvailability
    if (availability && !availability.isAvailable) {
      setCartNotice('This item is currently out of stock.')
      return
    }
    const result = addItem(
      {
        shopSlug: slug,
        shopName: shop.name,
        productId: product.id,
        variantId: selectedVariant?.id ?? null,
        title: product.title,
        variantName: selectedVariant?.name ?? null,
        variantAttributes: selectedVariant?.attributes ?? {},
        unitPriceMinor: selectedVariant?.priceMinor ?? product.priceMinor,
        quantity: 1,
        imagePath: selectedImage?.storagePath ?? images.find((image) => image.isPrimary)?.storagePath ?? images[0]?.storagePath ?? null,
      },
      options,
    )
    if (result.status === 'needs-confirmation') {
      setConfirmReplace(true)
      return
    }
    setConfirmReplace(false)
    setCartNotice(`Added to cart for ${shop.name}.`)
  }

  if (productQuery.isLoading) {
    return (
      <div role="status" aria-label="Loading product">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="aspect-[4/3] animate-tk-pulse rounded-2xl bg-line" aria-hidden="true" />
          <div className="space-y-3" aria-hidden="true">
            <div className="h-8 w-2/3 animate-tk-pulse rounded-lg bg-line" />
            <div className="h-5 w-1/3 animate-tk-pulse rounded-lg bg-line" />
            <div className="h-24 animate-tk-pulse rounded-lg bg-line" />
          </div>
        </div>
        <span className="sr-only">Loading product…</span>
      </div>
    )
  }

  if (productQuery.isError) {
    return (
      <div className="mx-auto max-w-3xl">
        <Link to={backLink.to} className="text-sm font-semibold text-brand-dark hover:underline">{backLink.label}</Link>
        <section className="mt-4 rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
          <h1 className="text-xl font-semibold">Product unavailable</h1>
          <p className="mt-2 text-sm text-muted">This product could not be loaded right now.</p>
          <p className={`${errorClasses} mt-4`}>{getProductErrorMessage(productQuery.error)}</p>
          <button
            type="button"
            onClick={() => void productQuery.refetch()}
            className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
          >
            Try again
          </button>
        </section>
      </div>
    )
  }

  if (!product) {
    return (
      <div className="mx-auto max-w-3xl">
        <Link to={backLink.to} className="text-sm font-semibold text-brand-dark hover:underline">{backLink.label}</Link>
        <section className="mt-4 rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
          <h1 className="text-xl font-semibold">Product not found</h1>
          <p className="mt-2 text-sm text-muted">This product isn't available right now.</p>
        </section>
      </div>
    )
  }

  const categories = [product.platformCategoryName, product.shopCategoryName].filter(Boolean)
  const isTemporarilyClosed = shop?.status === 'temporarily_closed'
  const isExpired = Boolean(shop?.isExpired)
  const cannotAcceptOrders = isTemporarilyClosed || isExpired

  return (
    <div className="mx-auto max-w-5xl">
      <Link to={backLink.to} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark hover:underline">
        {backLink.label}
      </Link>

      {cannotAcceptOrders ? (
        <p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
          {isTemporarilyClosed
            ? 'This shop is temporarily closed and is not accepting orders right now.'
            : "This shop's selling plan has expired and it is not accepting orders right now. You can still browse its products."}
        </p>
      ) : null}
      <div className="mt-2 grid gap-6 md:grid-cols-2">
        <section aria-label="Product images">
          <div className="aspect-[4/3] overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
            {selectedImage && imageUrlsQuery.data?.[selectedImage.storagePath] && !failedImagePaths.has(selectedImage.storagePath) ? (
              <img
                src={imageUrlsQuery.data[selectedImage.storagePath]}
                alt={selectedImage.altText ?? product.title}
                className="h-full w-full object-cover"
                onError={() =>
                  setFailedImagePaths((current) => new Set(current).add(selectedImage.storagePath))
                }
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-muted">
                <ImageOff size={32} aria-hidden="true" />
                <span className="text-sm">No photo available</span>
              </div>
            )}
          </div>
          {images.length > 1 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {images.map((image) => {
                const url = imageUrlsQuery.data?.[image.storagePath]
                const isSelected = selectedImage?.id === image.id
                return (
                  <button
                    key={image.id}
                    type="button"
                    onClick={() => setSelectedImageId(image.id)}
                    aria-pressed={isSelected}
                    aria-label={`View image ${images.indexOf(image) + 1}`}
                    className={`h-16 w-20 overflow-hidden rounded-xl border-2 bg-white ${isSelected ? 'border-brand' : 'border-line hover:border-brand/50'}`}
                  >
                    {url && !failedImagePaths.has(image.storagePath) ? (
                      <img
                        src={url}
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                        onError={() =>
                          setFailedImagePaths((current) => new Set(current).add(image.storagePath))
                        }
                      />
                    ) : (
                      <span className="flex h-full items-center justify-center text-muted"><ImageOff size={16} aria-hidden="true" /></span>
                    )}
                  </button>
                )
              })}
            </div>
          ) : null}
          {imagesQuery.isError ? (
            <p role="alert" className={`${errorClasses} mt-3`}>
              {getProductErrorMessage(imagesQuery.error, 'Product photos could not be loaded.')}
            </p>
          ) : null}
        </section>

        <section className="rounded-2xl border border-line bg-white p-6 shadow-soft md:p-7" aria-labelledby="product-title">
          {categories.length > 0 ? (
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-dark">
              {categories.join(' · ')}
            </p>
          ) : null}
          <h1 id="product-title" className="mt-2 text-3xl font-semibold tracking-tight">{product.title}</h1>
          <p className="mt-3 text-xl font-semibold text-ink" aria-live="polite">
            {formatKes(effectivePriceMinor)}
            {selectedVariant && selectedVariant.priceMinor === null ? (
              <span className="ml-2 text-xs font-normal text-muted">(product price)</span>
            ) : null}
          </p>
          {availabilityLabel ? (
            <p className={`mt-2 text-sm font-medium ${availabilityLabel === 'Out of stock' ? 'text-red-700' : 'text-green-700'}`}>
              {availabilityLabel}
            </p>
          ) : null}
          {!cannotAcceptOrders ? (
            <div className="mt-3">
              <PublicFulfillmentInfo slug={slug} tone="light" />
            </div>
          ) : null}
          {product.description ? (
            <p className="mt-4 whitespace-pre-line text-sm leading-6 text-muted">{product.description}</p>
          ) : null}

          <div className="mt-5">
            <label className="sr-only" htmlFor="public-product-url">Public product URL</label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="public-product-url"
                aria-label="Public product URL"
                readOnly
                value={productUrl}
                onFocus={(event) => event.currentTarget.select()}
                className="w-full min-w-0 flex-[1_1_13rem] rounded-xl border border-line bg-white px-3 py-2.5 text-base text-ink sm:w-64 sm:flex-none sm:text-xs"
              />
              <button
                type="button"
                onClick={() => void copyProductUrl()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-white px-3 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
              >
                {copyStatus === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                Copy URL
              </button>
            </div>
            {copyStatus === 'copied' ? (
              <p role="status" className="mt-2 text-xs font-medium text-green-700">Product URL copied.</p>
            ) : null}
            {copyStatus === 'error' ? (
              <p role="alert" className="mt-2 text-xs text-red-700">
                Copy or share is unavailable. Select the URL above to copy it manually.
              </p>
            ) : null}
          </div>

          {variantsQuery.isLoading ? (
            <p className="mt-6 text-sm text-muted" role="status">Loading options…</p>
          ) : variantsQuery.isError ? (
            <p role="alert" className={`${errorClasses} mt-6`}>
              {getProductErrorMessage(variantsQuery.error, 'Product options could not be loaded.')}
            </p>
          ) : variants.length > 0 ? (
            <div className="mt-6 rounded-2xl border border-line bg-white p-4 sm:p-5" aria-label="Product options and pagination">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">
                  {variants.length === 1 ? '1 option' : `${variants.length} options`}
                </h2>
                {Math.ceil(variants.length / OPTION_PAGE_SIZE) > 1 ? (
                  <p className="text-sm text-muted" role="status">
                    Page {optionPage + 1} of {Math.ceil(variants.length / OPTION_PAGE_SIZE)}
                  </p>
                ) : null}
              </div>
              <fieldset>
                <legend className="sr-only">Options</legend>
                <div className="grid grid-cols-1 gap-2">
                  {variants.slice(optionPage * OPTION_PAGE_SIZE, (optionPage + 1) * OPTION_PAGE_SIZE).map((variant) => {
                    const isSelected = selectedVariantId === variant.id
                    const variantPrice = variant.priceMinor ?? product.priceMinor
                    return (
                      <label
                        key={variant.id}
                        className={`flex min-h-11 cursor-pointer items-start justify-between gap-3 rounded-xl border px-4 py-3 transition ${isSelected ? 'border-brand bg-brand-soft/50' : 'border-line bg-white hover:bg-canvas'}`}
                      >
                        <span className="flex min-w-0 items-start gap-3">
                          <input
                            type="radio"
                            name="product-variant"
                            className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
                            checked={isSelected}
                            onChange={() => setSelectedVariantId(variant.id)}
                          />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-ink">{variant.name}</span>
                            <span className="block text-xs text-muted">
                              {Object.entries(variant.attributes).map(([key, value]) => `${key}: ${value}`).join(' · ')}
                            </span>
                            {(() => {
                              const label = publicAvailabilityLabel(
                                availabilityRows.find((row) => row.variantId === variant.id),
                              )
                              return label ? (
                                <span className={`block text-xs font-medium ${label === 'Out of stock' ? 'text-red-700' : 'text-green-700'}`}>
                                  {label}
                                </span>
                              ) : null
                            })()}
                          </span>
                        </span>
                        <span className="shrink-0 text-sm font-semibold text-ink">{formatKes(variantPrice)}</span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>
              {Math.ceil(variants.length / OPTION_PAGE_SIZE) > 1 ? (
                <CataloguePagination
                  page={optionPage}
                  totalPages={Math.ceil(variants.length / OPTION_PAGE_SIZE)}
                  onPrevious={() => setOptionPage((c) => Math.max(0, c - 1))}
                  onNext={() => setOptionPage((c) => Math.min(Math.ceil(variants.length / OPTION_PAGE_SIZE) - 1, c + 1))}
                />
              ) : null}
            </div>
          ) : null}

          <p className="mt-6 border-t border-line pt-4 text-xs leading-5 text-muted">
            {cannotAcceptOrders
              ? isTemporarilyClosed
                ? 'This shop is temporarily closed, so please check back later. Tokologue does not take payment or arrange delivery.'
                : "This shop's selling plan has expired, so please check back later. Tokologue does not take payment or arrange delivery."
              : 'Prices and availability are confirmed at checkout. Tokologue does not take payment or arrange delivery.'}
          </p>

          {!cannotAcceptOrders ? (
            <div className="mt-5 space-y-3">
              <button
                type="button"
                onClick={() => handleAddToCart()}
                disabled={Boolean(effectiveAvailability && !effectiveAvailability.isAvailable)}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ShoppingBag size={16} aria-hidden="true" />
                Add to cart
              </button>
              {cartNotice ? <p role="status" className="text-sm text-green-700">{cartNotice}</p> : null}
              {cart && cart.shopSlug === slug && cart.items.length > 0 ? (
                <Link to="/cart" className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas">
                  View cart ({cart.items.reduce((sum, item) => sum + item.quantity, 0)})
                </Link>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>



      {moreProducts.length > 0 ? (
        <section className="mt-8" aria-labelledby="more-from-shop-heading">
          <h2 id="more-from-shop-heading" className="text-lg font-semibold text-ink">More from this shop</h2>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {moreProducts.map((item) => {
              const url = item.primaryImagePath ? moreImageUrlsQuery.data?.[item.primaryImagePath] : undefined
              return (
                <li key={item.id}>
                  <Link to={`/shop/${slug}/products/${item.id}`} className="group block overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
                    <div className="aspect-[4/3] bg-canvas">
                      {url && !failedImagePaths.has(item.primaryImagePath ?? '') ? (
                        <img
                          src={url}
                          alt={item.title}
                          className="h-full w-full object-cover"
                          loading="lazy"
                          onError={() =>
                            setFailedImagePaths((current) => new Set(current).add(item.primaryImagePath ?? ''))
                          }
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-muted"><ImageOff size={22} aria-hidden="true" /></div>
                      )}
                    </div>
                    <div className="p-3">
                      <p className="line-clamp-2 font-medium text-ink group-hover:text-brand-dark">{item.title}</p>
                      <p className="mt-1 text-sm font-semibold text-ink">
                        {item.minVariantPriceMinor !== null && item.minVariantPriceMinor !== undefined
                          ? `From ${formatKes(item.minVariantPriceMinor)}`
                          : formatKes(item.priceMinor)}
                      </p>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmReplace}
        title="Replace cart?"
        description={`Your cart has items from ${cart?.shopName ?? 'another shop'}. You can only order from one shop at a time. Replace the cart with this item from ${shop?.name ?? 'this shop'}?`}
        confirmLabel="Replace cart"
        cancelLabel="Keep current cart"
        variant="danger"
        onConfirm={() => handleAddToCart({ replace: true })}
        onCancel={() => setConfirmReplace(false)}
      />
    </div>
  )
}
