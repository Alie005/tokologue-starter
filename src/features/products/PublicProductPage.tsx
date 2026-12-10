import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { ImageOff } from 'lucide-react'
import { errorClasses } from '../auth/styles'
import { formatKes } from './money'
import { getProductErrorMessage } from './productErrors'
import {
  usePublicProduct,
  usePublicProductImages,
  usePublicProductVariants,
  useSignedImageUrls,
} from './useProducts'

export function PublicProductPage() {
  const { slug = '', productId = '' } = useParams()
  const productQuery = usePublicProduct(slug, productId)
  const imagesQuery = usePublicProductImages(slug, productId)
  const variantsQuery = usePublicProductVariants(slug, productId)
  const product = productQuery.data ?? null
  const images = imagesQuery.data ?? []
  const variants = variantsQuery.data ?? []
  const imageUrlsQuery = useSignedImageUrls(images.map((image) => image.storagePath))
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null)

  const shopHref = `${import.meta.env.BASE_URL}shop/${slug}`
  const selectedImage =
    images.find((image) => image.id === selectedImageId) ??
    images.find((image) => image.isPrimary) ??
    images[0] ??
    null

  if (productQuery.isLoading) {
    return (
      <main className="min-h-screen bg-canvas px-5 py-10 text-ink">
        <p className="mx-auto max-w-3xl text-sm text-muted" role="status">Loading product…</p>
      </main>
    )
  }

  if (productQuery.isError) {
    return (
      <main className="min-h-screen bg-canvas px-5 py-10 text-ink">
        <div className="mx-auto max-w-3xl">
          <a href={shopHref} className="text-sm font-semibold text-brand-dark hover:underline">← Back to shop</a>
          <section className="mt-4 rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
            <h1 className="text-xl font-semibold">Product unavailable</h1>
            <p className="mt-2 text-sm text-muted">This product could not be loaded. Please try again.</p>
            <p className={`${errorClasses} mt-4`}>{getProductErrorMessage(productQuery.error)}</p>
          </section>
        </div>
      </main>
    )
  }

  if (!product) {
    return (
      <main className="min-h-screen bg-canvas px-5 py-10 text-ink">
        <div className="mx-auto max-w-3xl">
          <a href={shopHref} className="text-sm font-semibold text-brand-dark hover:underline">← Back to shop</a>
          <section className="mt-4 rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
            <h1 className="text-xl font-semibold">Product not found</h1>
            <p className="mt-2 text-sm text-muted">
              This product is unavailable, or it is no longer published by this shop.
            </p>
          </section>
        </div>
      </main>
    )
  }

  const categories = [product.platformCategoryName, product.shopCategoryName].filter(Boolean)

  return (
    <main className="min-h-screen bg-canvas px-5 py-8 text-ink md:px-9">
      <div className="mx-auto max-w-5xl">
        <a href={shopHref} className="text-sm font-semibold text-brand-dark hover:underline">← Back to shop</a>

        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <section aria-label="Product images">
            <div className="aspect-[4/3] overflow-hidden rounded-2xl border border-line bg-white shadow-soft">
              {selectedImage && imageUrlsQuery.data?.[selectedImage.storagePath] ? (
                <img
                  src={imageUrlsQuery.data[selectedImage.storagePath]}
                  alt={selectedImage.altText ?? product.title}
                  className="h-full w-full object-cover"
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
                      {url ? (
                        <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <span className="flex h-full items-center justify-center text-muted"><ImageOff size={16} /></span>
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
            <p className="mt-3 text-xl font-semibold text-ink">{formatKes(product.priceMinor)}</p>
            {product.description ? (
              <p className="mt-4 whitespace-pre-line text-sm leading-6 text-muted">{product.description}</p>
            ) : (
              <p className="mt-4 text-sm text-muted">No description has been added for this product.</p>
            )}

            {variantsQuery.isLoading ? (
              <p className="mt-6 text-sm text-muted" role="status">Loading options…</p>
            ) : variantsQuery.isError ? (
              <p role="alert" className={`${errorClasses} mt-6`}>
                {getProductErrorMessage(variantsQuery.error, 'Product options could not be loaded.')}
              </p>
            ) : variants.length > 0 ? (
              <div className="mt-6">
                <h2 className="text-sm font-semibold">Options</h2>
                <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                  {variants.map((variant) => (
                    <li key={variant.id} className="flex items-start justify-between gap-3 px-4 py-3">
                      <div>
                        <p className="text-sm font-medium text-ink">{variant.name}</p>
                        <p className="text-xs text-muted">
                          {Object.entries(variant.attributes).map(([key, value]) => `${key}: ${value}`).join(' · ')}
                        </p>
                      </div>
                      <p className="shrink-0 text-sm font-semibold text-ink">
                        {variant.priceMinor !== null ? formatKes(variant.priceMinor) : formatKes(product.priceMinor)}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <p className="mt-6 border-t border-line pt-4 text-xs leading-5 text-muted">
              To buy, contact this shop through the contact links on its shop page. Tokologue does not take
              payment or arrange delivery.
            </p>
          </section>
        </div>
      </div>
    </main>
  )
}
