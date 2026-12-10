import { useState } from 'react'
import { ImageOff, Trash2 } from 'lucide-react'
import { useToast } from '../../components/feedback/toast-context'
import { errorClasses, labelClasses } from '../auth/styles'
import { MAX_PRODUCT_IMAGES } from './imageFiles'
import { getProductErrorMessage } from './productErrors'
import {
  useDeleteProductImage,
  useProductImages,
  useReorderProductImage,
  useSetPrimaryProductImage,
  useSignedImageUrls,
  useUploadProductImage,
} from './useProducts'
import type { ProductRecord } from './types'

interface ProductImagesSectionProps {
  product: ProductRecord
}

export function ProductImagesSection({ product }: ProductImagesSectionProps) {
  const toast = useToast()
  const imagesQuery = useProductImages(product.id)
  const images = imagesQuery.data ?? []
  const imageUrlsQuery = useSignedImageUrls(images.map((image) => image.storagePath))
  const uploadImage = useUploadProductImage()
  const deleteImage = useDeleteProductImage()
  const setPrimaryImage = useSetPrimaryProductImage()
  const reorderImage = useReorderProductImage()

  const [uploadErrors, setUploadErrors] = useState<string[]>([])
  const [isUploading, setIsUploading] = useState(false)
  const isDeleted = product.status === 'deleted'

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList) return
    const selected = [...fileList]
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
        await uploadImage.mutateAsync({ product, file, sortOrder: nextSort, isPrimary: nextIsPrimary })
        nextSort += 1
        nextIsPrimary = false
      } catch (mutationError) {
        errors.push(getProductErrorMessage(mutationError, `Could not upload “${file.name}”.`))
      }
    }
    setUploadErrors(errors)
    setIsUploading(false)
    if (errors.length === 0) {
      toast.success(selected.length === 1 ? 'Image added.' : `${selected.length} images added.`)
    }
  }

  const moveImage = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= images.length) return
    try {
      const current = images[index]
      const neighbor = images[targetIndex]
      await reorderImage.mutateAsync({ imageId: current.id, sortOrder: neighbor.sortOrder })
      await reorderImage.mutateAsync({ imageId: neighbor.id, sortOrder: current.sortOrder })
    } catch (mutationError) {
      toast.error(getProductErrorMessage(mutationError, 'Could not reorder images.'), { onRetry: () => void moveImage(index, direction) })
    }
  }

  const makePrimary = async (imageId: string) => {
    try {
      await setPrimaryImage.mutateAsync({ imageId })
      toast.success('Primary image updated.')
    } catch (mutationError) {
      toast.error(getProductErrorMessage(mutationError), { onRetry: () => void makePrimary(imageId) })
    }
  }

  const removeImage = async (imageId: string) => {
    try {
      await deleteImage.mutateAsync(images.find((image) => image.id === imageId)!)
      toast.success('Image removed.')
    } catch (mutationError) {
      toast.error(getProductErrorMessage(mutationError, 'Could not delete this image.'), { onRetry: () => void removeImage(imageId) })
    }
  }

  return (
    <section aria-labelledby="images-heading">
      <div>
        <h2 id="images-heading" className="text-lg font-semibold">Images</h2>
        <p className="text-sm text-muted">
          {images.length} of {MAX_PRODUCT_IMAGES} images. JPEG, PNG, or WebP up to 5 MB each; large photos are resized for the catalogue.
        </p>
      </div>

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
              <li key={image.id} className="overflow-hidden rounded-2xl border border-line bg-white">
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
                        <button type="button" onClick={() => void makePrimary(image.id)} className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-canvas">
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
                        onClick={() => void removeImage(image.id)}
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
  )
}
