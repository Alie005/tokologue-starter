import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ImageOff, Plus, Trash2 } from 'lucide-react'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import { supabase } from '../../lib/supabase'
import { useShop } from '../shops/useShops'
import {
  formatVariantAttributes,
  parseVariantAttributes,
  productStatusClasses,
  productStatusLabels,
} from './catalogue'
import { MAX_PRODUCT_IMAGES, PRODUCT_IMAGE_BUCKET } from './imageFiles'
import { formatKes, kesInputValue, parseKesToMinor } from './money'
import { ProductForm, type ProductFormValues } from './ProductForm'
import { getProductErrorMessage } from './productErrors'
import { usePlatformCategories, useShopCategories } from './useCategories'
import {
  useCreateVariant,
  useDeleteProduct,
  useDeleteProductImage,
  useDeleteVariant,
  useProduct,
  useProductImages,
  useProductVariants,
  useReorderProductImage,
  useSetPrimaryProductImage,
  useSetProductStatus,
  useSignedImageUrls,
  useUpdateProduct,
  useUpdateVariant,
  useUploadProductImage,
  type VariantInput,
} from './useProducts'
import type { ProductStatus, ProductVariantRecord } from './types'

function VariantForm({
  initial,
  productId,
  isSaving,
  onSubmit,
  onCancel,
}: {
  initial: ProductVariantRecord | null
  productId: string
  isSaving: boolean
  onSubmit: (input: VariantInput) => void
  onCancel?: () => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [sku, setSku] = useState(initial?.sku ?? '')
  const [attributesText, setAttributesText] = useState(
    initial ? formatVariantAttributes(initial.attributes) : '',
  )
  const [price, setPrice] = useState(kesInputValue(initial?.priceMinor))
  const [sortOrder, setSortOrder] = useState(String(initial?.sortOrder ?? 0))
  const [isActive, setIsActive] = useState(initial?.isActive ?? true)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (!name.trim()) {
      setError('Enter a variant name.')
      return
    }
    let attributes: Record<string, string>
    try {
      attributes = parseVariantAttributes(attributesText)
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : 'Check the variant attributes.')
      return
    }
    let priceMinor: number | null = null
    if (price.trim()) {
      try {
        priceMinor = parseKesToMinor(price)
      } catch (parseError) {
        setError(parseError instanceof Error ? parseError.message : 'Enter a valid KES price.')
        return
      }
    }
    const parsedSort = Number.parseInt(sortOrder, 10)
    if (!Number.isInteger(parsedSort) || parsedSort < 0) {
      setError('Sort order must be a whole number of 0 or more.')
      return
    }
    onSubmit({
      productId,
      name: name.trim(),
      sku: sku.trim() ? sku.trim() : null,
      attributes,
      priceMinor,
      sortOrder: parsedSort,
      isActive,
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-line bg-canvas p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelClasses} htmlFor={`variant-name-${initial?.id ?? 'new'}`}>Variant name</label>
          <input id={`variant-name-${initial?.id ?? 'new'}`} className={inputClasses} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Large / Red" maxLength={120} required />
        </div>
        <div>
          <label className={labelClasses} htmlFor={`variant-sku-${initial?.id ?? 'new'}`}>SKU (optional)</label>
          <input id={`variant-sku-${initial?.id ?? 'new'}`} className={inputClasses} value={sku} onChange={(event) => setSku(event.target.value)} maxLength={64} />
        </div>
      </div>
      <div>
        <label className={labelClasses} htmlFor={`variant-attrs-${initial?.id ?? 'new'}`}>Attributes (one per line)</label>
        <textarea
          id={`variant-attrs-${initial?.id ?? 'new'}`}
          className={`${inputClasses} min-h-20`}
          value={attributesText}
          onChange={(event) => setAttributesText(event.target.value)}
          placeholder={'Size: Large\nColour: Red'}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className={labelClasses} htmlFor={`variant-price-${initial?.id ?? 'new'}`}>Price override KES (optional)</label>
          <input id={`variant-price-${initial?.id ?? 'new'}`} className={inputClasses} value={price} onChange={(event) => setPrice(event.target.value)} placeholder="Uses product price" inputMode="decimal" />
        </div>
        <div>
          <label className={labelClasses} htmlFor={`variant-sort-${initial?.id ?? 'new'}`}>Sort order</label>
          <input id={`variant-sort-${initial?.id ?? 'new'}`} className={inputClasses} value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} inputMode="numeric" />
        </div>
        <label className="flex items-end gap-2 pb-2 text-sm font-medium text-ink">
          <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
          Active
        </label>
      </div>
      {error ? <p role="alert" className={errorClasses}>{error}</p> : null}
      <div className="flex gap-2">
        <button type="submit" disabled={isSaving} className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
          {isSaving ? 'Saving…' : initial ? 'Save variant' : 'Add variant'}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel} disabled={isSaving} className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-60">
            Cancel
          </button>
        ) : null}
      </div>
    </form>
  )
}

export function ProductDetailPage() {
  const { productId = '' } = useParams()
  const navigate = useNavigate()
  const productQuery = useProduct(productId)
  const product = productQuery.data ?? null
  const shopQuery = useShop(product?.shopId ?? '')
  const platformCategoriesQuery = usePlatformCategories()
  const shopCategoriesQuery = useShopCategories(product?.shopId ?? '')
  const imagesQuery = useProductImages(productId)
  const variantsQuery = useProductVariants(productId)
  const images = imagesQuery.data ?? []
  const variants = variantsQuery.data ?? []
  const imageUrlsQuery = useSignedImageUrls(images.map((image) => image.storagePath))

  const updateProduct = useUpdateProduct()
  const setStatus = useSetProductStatus()
  const deleteProduct = useDeleteProduct()
  const uploadImage = useUploadProductImage()
  const deleteImage = useDeleteProductImage()
  const setPrimaryImage = useSetPrimaryProductImage()
  const reorderImage = useReorderProductImage()
  const createVariant = useCreateVariant()
  const updateVariant = useUpdateVariant()
  const deleteVariant = useDeleteVariant()

  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<'publish' | 'archive' | 'delete' | null>(null)
  const [uploadErrors, setUploadErrors] = useState<string[]>([])
  const [isUploading, setIsUploading] = useState(false)
  const [editingVariant, setEditingVariant] = useState<ProductVariantRecord | null>(null)
  const [variantError, setVariantError] = useState<string | null>(null)
  const [imageError, setImageError] = useState<string | null>(null)

  const backHref = product
    ? `${import.meta.env.BASE_URL}workspace/products?shopId=${product.shopId}`
    : `${import.meta.env.BASE_URL}workspace/products`

  const handleSave = async (values: ProductFormValues) => {
    if (!product) return
    setActionError(null)
    setSaveMessage(null)
    try {
      await updateProduct.mutateAsync({ productId: product.id, ...values })
      setSaveMessage('Product saved.')
    } catch (mutationError) {
      setActionError(getProductErrorMessage(mutationError, 'Could not save this product.'))
    }
  }

  const runStatus = async (status: ProductStatus) => {
    if (!product) return
    setActionError(null)
    setSaveMessage(null)
    try {
      await setStatus.mutateAsync({ productId: product.id, status })
      setConfirming(null)
    } catch (mutationError) {
      setActionError(getProductErrorMessage(mutationError, 'Could not change this product status.'))
    }
  }

  const handleDelete = async () => {
    if (!product) return
    setActionError(null)
    try {
      const paths = images.map((image) => image.storagePath)
      await deleteProduct.mutateAsync({ productId: product.id })
      if (supabase && paths.length > 0) {
        try {
          await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove(paths)
        } catch {
          // Product is already soft-deleted; leftover private objects are unreachable.
        }
      }
      navigate(`/workspace/products?shopId=${product.shopId}`, { replace: true })
    } catch (mutationError) {
      setActionError(getProductErrorMessage(mutationError, 'Could not delete this product.'))
    }
  }

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || !product) return
    const selected = [...fileList]
    setImageError(null)
    setUploadErrors([])
    if (images.length + selected.length > MAX_PRODUCT_IMAGES) {
      setUploadErrors([
        `A product can have at most eight images. This product already has ${images.length}; remove some before uploading ${selected.length} more.`,
      ])
      return
    }
    setIsUploading(true)
    const errors: string[] = []
    let nextSort = images.length
    let nextIsPrimary = !images.some((image) => image.isPrimary)
    for (const file of selected) {
      try {
        await uploadImage.mutateAsync({
          product,
          file,
          sortOrder: nextSort,
          isPrimary: nextIsPrimary,
        })
        nextSort += 1
        nextIsPrimary = false
      } catch (mutationError) {
        errors.push(getProductErrorMessage(mutationError, `Could not upload “${file.name}”.`))
      }
    }
    setUploadErrors(errors)
    setIsUploading(false)
  }

  const moveImage = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= images.length) return
    setImageError(null)
    try {
      const current = images[index]
      const neighbor = images[targetIndex]
      await reorderImage.mutateAsync({ imageId: current.id, sortOrder: neighbor.sortOrder })
      await reorderImage.mutateAsync({ imageId: neighbor.id, sortOrder: current.sortOrder })
    } catch (mutationError) {
      setImageError(getProductErrorMessage(mutationError, 'Could not reorder images.'))
    }
  }

  const handleCreateVariant = async (input: VariantInput) => {
    setVariantError(null)
    try {
      await createVariant.mutateAsync(input)
    } catch (mutationError) {
      setVariantError(getProductErrorMessage(mutationError, 'Could not add this variant.'))
    }
  }

  const handleUpdateVariant = async (input: VariantInput) => {
    if (!editingVariant) return
    setVariantError(null)
    try {
      await updateVariant.mutateAsync({ variantId: editingVariant.id, input })
      setEditingVariant(null)
    } catch (mutationError) {
      setVariantError(getProductErrorMessage(mutationError, 'Could not save this variant.'))
    }
  }

  if (productQuery.isLoading) {
    return (
      <main className="min-h-screen bg-canvas px-5 py-10 text-ink">
        <p className="mx-auto max-w-3xl text-sm text-muted" role="status">Loading product…</p>
      </main>
    )
  }

  if (productQuery.isError || !product) {
    return (
      <main className="min-h-screen bg-canvas px-5 py-10 text-ink">
        <div className="mx-auto max-w-3xl">
          <a href={backHref} className="text-sm font-semibold text-brand-dark hover:underline">← Back to products</a>
          <section className="mt-4 rounded-2xl border border-line bg-white p-6 shadow-soft" role="alert">
            <h1 className="text-xl font-semibold">Product unavailable</h1>
            <p className="mt-2 text-sm text-muted">
              This product was not found, or you do not have permission to access it.
            </p>
            {productQuery.isError ? (
              <p className={`${errorClasses} mt-4`}>{getProductErrorMessage(productQuery.error)}</p>
            ) : null}
          </section>
        </div>
      </main>
    )
  }

  const shop = shopQuery.data ?? null
  const shopIsPublished = shop?.status === 'published'
  const isDeleted = product.status === 'deleted'

  return (
    <main className="min-h-screen bg-canvas px-5 py-8 text-ink md:px-9">
      <div className="mx-auto max-w-4xl">
        <a href={backHref} className="text-sm font-semibold text-brand-dark hover:underline">← Back to products</a>

        <div className="mt-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">{product.title}</h1>
            <p className="mt-1 text-sm text-muted">
              in {shop ? shop.name : 'your shop'}
              {shop ? ` · Shop: ${shop.status.replace('_', ' ')}` : ''}
            </p>
          </div>
          <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${productStatusClasses[product.status]}`}>
            {productStatusLabels[product.status]}
          </span>
        </div>

        {isDeleted ? (
          <p role="alert" className={`${errorClasses} mt-4`}>
            This product has been deleted. It is no longer available to shoppers or in your catalogue, but its
            record is retained for historical accuracy. Deleted products cannot be restored.
          </p>
        ) : null}
        {!shopIsPublished && !isDeleted ? (
          <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
            This product’s shop is not Published, so the product cannot be published or shown to shoppers
            until the shop is published.
          </p>
        ) : null}
        {actionError ? <p role="alert" className={`${errorClasses} mt-4`}>{actionError}</p> : null}
        {saveMessage ? <p role="status" className="mt-4 text-sm font-medium text-green-700">{saveMessage}</p> : null}

        {!isDeleted ? (
          <section className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="edit-product-heading">
            <h2 id="edit-product-heading" className="mb-4 text-lg font-semibold">Product details</h2>
            <ProductForm
              key={`${product.id}-${product.updatedAt}`}
              platformCategories={platformCategoriesQuery.data ?? []}
              shopCategories={shopCategoriesQuery.data ?? []}
              initial={product}
              submitLabel="Save changes"
              isSaving={updateProduct.isPending}
              error={null}
              onSubmit={(values) => void handleSave(values)}
            />
            <dl className="mt-5 grid gap-2 border-t border-line pt-4 text-xs text-muted sm:grid-cols-3">
              <div>
                <dt className="font-semibold text-ink">Created</dt>
                <dd>{new Date(product.createdAt).toLocaleString()}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">First published</dt>
                <dd>{product.publishedAt ? new Date(product.publishedAt).toLocaleString() : 'Not published yet'}</dd>
              </div>
              <div>
                <dt className="font-semibold text-ink">Price</dt>
                <dd>{formatKes(product.priceMinor)} ({product.currency})</dd>
              </div>
            </dl>
          </section>
        ) : null}

        {!isDeleted ? (
          <section className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="lifecycle-heading">
            <h2 id="lifecycle-heading" className="text-lg font-semibold">Visibility and lifecycle</h2>
            <p className="mt-1 text-sm text-muted">
              Hiding removes a product from shoppers without deleting it. Archiving also removes it from public
              views but keeps it manageable here; restoring returns it to Draft.
            </p>
            {confirming ? (
              <div className="mt-4 rounded-xl border border-line bg-canvas p-4" role="group" aria-label="Confirm lifecycle action">
                <p className="text-sm text-ink">
                  {confirming === 'publish' && 'Publish this product? It will appear in this shop’s public catalogue while the shop is Published.'}
                  {confirming === 'archive' && 'Archive this product? It will disappear from public views but remain in your catalogue management.'}
                  {confirming === 'delete' && 'Delete this product? It will disappear permanently from public views. Historical order records keep their original product information.'}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={setStatus.isPending || deleteProduct.isPending}
                    onClick={() => void (confirming === 'delete' ? handleDelete() : runStatus(confirming === 'publish' ? 'published' : 'archived'))}
                    className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60 ${confirming === 'delete' ? 'bg-red-700 hover:bg-red-800' : 'bg-brand hover:bg-brand-dark'}`}
                  >
                    {confirming === 'delete' ? 'Delete product' : confirming === 'publish' ? 'Publish product' : 'Archive product'}
                  </button>
                  <button type="button" onClick={() => setConfirming(null)} disabled={setStatus.isPending || deleteProduct.isPending} className="rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-60">
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex flex-wrap gap-2">
                {product.status === 'draft' ? (
                  <button type="button" onClick={() => setConfirming('publish')} disabled={!shopIsPublished} className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50">
                    Publish product
                  </button>
                ) : null}
                {product.status === 'published' ? (
                  <button type="button" onClick={() => void runStatus('hidden')} disabled={setStatus.isPending} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-60">
                    Hide product
                  </button>
                ) : null}
                {product.status === 'hidden' ? (
                  <button type="button" onClick={() => void runStatus('published')} disabled={!shopIsPublished || setStatus.isPending} className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
                    Unhide (publish)
                  </button>
                ) : null}
                {product.status === 'archived' ? (
                  <button type="button" onClick={() => void runStatus('draft')} disabled={setStatus.isPending} className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
                    Restore to draft
                  </button>
                ) : null}
                {product.status !== 'archived' ? (
                  <button type="button" onClick={() => setConfirming('archive')} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas">
                    Archive product
                  </button>
                ) : null}
                <button type="button" onClick={() => setConfirming('delete')} className="rounded-xl border border-red-200 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50">
                  Delete product
                </button>
              </div>
            )}
          </section>
        ) : null}

        <section className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="images-heading">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <h2 id="images-heading" className="text-lg font-semibold">Images</h2>
              <p className="text-sm text-muted">
                {images.length} of {MAX_PRODUCT_IMAGES} images. JPEG, PNG, or WebP up to 5 MB each; large photos are resized for the catalogue.
              </p>
            </div>
          </div>

          {imageError ? <p role="alert" className={`${errorClasses} mt-3`}>{imageError}</p> : null}
          {uploadErrors.length > 0 ? (
            <div role="alert" className="mt-3 space-y-1">
              {uploadErrors.map((message) => (
                <p key={message} className={errorClasses}>{message}</p>
              ))}
            </div>
          ) : null}

          {imagesQuery.isLoading ? (
            <p className="mt-4 text-sm text-muted" role="status">Loading images…</p>
          ) : imagesQuery.isError ? (
            <p role="alert" className={`${errorClasses} mt-4`}>{getProductErrorMessage(imagesQuery.error, 'Could not load images.')}</p>
          ) : images.length === 0 ? (
            <p className="mt-4 rounded-xl bg-canvas px-4 py-4 text-sm text-muted">No images yet. Add a clear photo so shoppers can see this product.</p>
          ) : (
            <ul className="mt-4 grid gap-4 sm:grid-cols-2">
              {images.map((image, index) => {
                const url = imageUrlsQuery.data?.[image.storagePath]
                return (
                  <li key={image.id} className="overflow-hidden rounded-2xl border border-line">
                    <div className="aspect-[4/3] bg-canvas">
                      {url ? (
                        <img src={url} alt={image.altText ?? product.title} className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-muted"><ImageOff size={26} aria-hidden="true" /></div>
                      )}
                    </div>
                    <div className="p-3">
                      <p className="text-xs text-muted">
                        {image.isPrimary ? 'Primary image · ' : ''}
                        {image.width}×{image.height} · {(image.sizeBytes / 1024).toFixed(0)} KB
                        {image.originalFilename ? ` · ${image.originalFilename}` : ''}
                      </p>
                      {!isDeleted ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {!image.isPrimary ? (
                            <button type="button" onClick={() => void setPrimaryImage.mutateAsync({ imageId: image.id }).catch((e: unknown) => setImageError(getProductErrorMessage(e)))} className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-canvas">
                              Make primary
                            </button>
                          ) : null}
                          <button type="button" onClick={() => void moveImage(index, -1)} disabled={index === 0} className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-canvas disabled:opacity-40">
                            Move earlier
                          </button>
                          <button type="button" onClick={() => void moveImage(index, 1)} disabled={index === images.length - 1} className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-canvas disabled:opacity-40">
                            Move later
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void deleteImage.mutateAsync(image).catch((e: unknown) =>
                                setImageError(getProductErrorMessage(e, 'Could not delete this image.')),
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

          {!isDeleted ? (
            <div className="mt-5 border-t border-line pt-4">
              <label className={labelClasses} htmlFor="product-image-upload">
                Add images
              </label>
              <input
                id="product-image-upload"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                disabled={isUploading || images.length >= MAX_PRODUCT_IMAGES}
                onChange={(event) => {
                  void handleFiles(event.target.files)
                  event.target.value = ''
                }}
                className="block w-full max-w-md text-sm text-ink file:mr-3 file:rounded-xl file:border file:border-line file:bg-white file:px-4 file:py-2 file:text-sm file:font-semibold hover:file:bg-canvas disabled:opacity-50"
              />
              <p className="mt-1 text-xs text-muted" role="status">
                {isUploading ? 'Validating and uploading images…' : 'Files are checked and optimized before they are saved.'}
              </p>
            </div>
          ) : null}
        </section>

        <section className="mt-6 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6" aria-labelledby="variants-heading">
          <h2 id="variants-heading" className="text-lg font-semibold">Variants</h2>
          <p className="mt-1 text-sm text-muted">
            Optional variations such as size or colour. A variant price overrides the product price.
          </p>

          {variantError ? <p role="alert" className={`${errorClasses} mt-3`}>{variantError}</p> : null}

          {variantsQuery.isLoading ? (
            <p className="mt-4 text-sm text-muted" role="status">Loading variants…</p>
          ) : variantsQuery.isError ? (
            <p role="alert" className={`${errorClasses} mt-4`}>{getProductErrorMessage(variantsQuery.error, 'Could not load variants.')}</p>
          ) : variants.length === 0 ? (
            <p className="mt-4 rounded-xl bg-canvas px-4 py-4 text-sm text-muted">No variants yet. This product sells as a single item unless you add variants.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
              {variants.map((variant) =>
                editingVariant?.id === variant.id ? (
                  <li key={variant.id} className="p-4">
                    <VariantForm
                      key={variant.id}
                      initial={variant}
                      productId={product.id}
                      isSaving={updateVariant.isPending}
                      onSubmit={(input) => void handleUpdateVariant(input)}
                      onCancel={() => setEditingVariant(null)}
                    />
                  </li>
                ) : (
                  <li key={variant.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="font-medium text-ink">
                        {variant.name}
                        {!variant.isActive ? (
                          <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Inactive</span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted">
                        {Object.entries(variant.attributes).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                        {variant.sku ? ` · SKU ${variant.sku}` : ''}
                      </p>
                      <p className="text-xs text-muted">
                        {variant.priceMinor !== null ? formatKes(variant.priceMinor) : `Uses product price (${formatKes(product.priceMinor)})`}
                      </p>
                    </div>
                    {!isDeleted ? (
                      <div className="flex shrink-0 gap-2">
                        <button type="button" onClick={() => { setEditingVariant(variant); setVariantError(null) }} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-canvas">
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void deleteVariant.mutateAsync({ variantId: variant.id }).catch((e: unknown) =>
                              setVariantError(getProductErrorMessage(e, 'Could not delete this variant.')),
                            )
                          }
                          className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          Delete
                        </button>
                      </div>
                    ) : null}
                  </li>
                ),
              )}
            </ul>
          )}

          {!isDeleted ? (
            <div className="mt-5 border-t border-line pt-4">
              <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
                <Plus size={15} /> Add a variant
              </p>
              <VariantForm
                key="new-variant"
                initial={null}
                productId={product.id}
                isSaving={createVariant.isPending}
                onSubmit={(input) => void handleCreateVariant(input)}
              />
            </div>
          ) : null}
        </section>
      </div>
    </main>
  )
}
