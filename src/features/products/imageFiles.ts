export const PRODUCT_IMAGE_BUCKET = 'product-images'
export const MAX_PRODUCT_IMAGES = 8
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const MAX_IMAGE_DIMENSION = 12000
export const MAX_IMAGE_PIXELS = 40_000_000
export const MAX_OPTIMIZED_DIMENSION = 1920

export type SniffedImageType = 'image/jpeg' | 'image/png' | 'image/webp'

const EXTENSIONS_BY_TYPE: Record<SniffedImageType, string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
}

const EXTENSION_BY_TYPE: Record<SniffedImageType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/**
 * Identify the actual image type from magic bytes. Returns null for
 * anything that is not a JPEG, PNG, or WebP byte stream.
 */
export function sniffImageType(bytes: Uint8Array): SniffedImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
}

export interface ImageFileMetadata {
  name: string
  size: number
  type: string
}

/** Returns a seller-facing error message, or null when metadata is valid. */
export function validateImageFileMetadata(file: ImageFileMetadata): string | null {
  if (file.size <= 0) {
    return `“${file.name}” is empty.`
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return `“${file.name}” is larger than 5 MB.`
  }
  if (file.type && !(file.type in EXTENSIONS_BY_TYPE)) {
    return `“${file.name}” is not a JPEG, PNG, or WebP image.`
  }
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const allowedForDeclared = file.type
    ? EXTENSIONS_BY_TYPE[file.type as SniffedImageType] ?? []
    : []
  if (file.type && !allowedForDeclared.includes(extension)) {
    return `“${file.name}” has an extension that does not match its type.`
  }
  return null
}

async function decodeImageSource(file: File): Promise<{
  width: number
  height: number
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void
  close: () => void
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, width, height) => ctx.drawImage(bitmap, 0, 0, width, height),
        close: () => bitmap.close(),
      }
    } catch {
      // Fall through to the <img> decoder below.
    }
  }

  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('decode failed'))
      image.src = url
    })
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error('decode failed')
    }
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      draw: (ctx, width, height) => ctx.drawImage(image, 0, 0, width, height),
      close: () => URL.revokeObjectURL(url),
    }
  } catch {
    URL.revokeObjectURL(url)
    throw new Error('That file could not be read as an image. It may be corrupted.')
  }
}

function assertValidDimensions(name: string, width: number, height: number): void {
  if (
    width > MAX_IMAGE_DIMENSION ||
    height > MAX_IMAGE_DIMENSION ||
    width * height > MAX_IMAGE_PIXELS
  ) {
    throw new Error(
      `“${name}” is too large (${width}×${height}). Use an image no larger than ${MAX_IMAGE_DIMENSION}px per side.`,
    )
  }
}

function encodeCanvas(
  canvas: HTMLCanvasElement,
  mimeType: SniffedImageType,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob && blob.type === mimeType ? blob : null), mimeType, quality)
  })
}

export interface OptimizedImage {
  blob: Blob
  mimeType: SniffedImageType
  width: number
  height: number
  extension: string
}

/**
 * Validate the actual bytes of an image file (magic-byte sniffing plus a
 * real decode for dimensions), then re-encode it at catalogue size/quality.
 * Throws seller-facing Errors for every rejection path; nothing is uploaded
 * by this function.
 */
export async function optimizeProductImage(file: File): Promise<OptimizedImage> {
  const metadataError = validateImageFileMetadata(file)
  if (metadataError) {
    throw new Error(metadataError)
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const sniffed = sniffImageType(bytes)
  if (!sniffed) {
    throw new Error(`“${file.name}” is not a JPEG, PNG, or WebP image.`)
  }
  if (file.type && file.type !== sniffed) {
    throw new Error(
      `“${file.name}” has a type (“${file.type}”) that does not match its actual image content.`,
    )
  }

  const source = await decodeImageSource(file)
  try {
    assertValidDimensions(file.name, source.width, source.height)

    const scale = Math.min(1, MAX_OPTIMIZED_DIMENSION / Math.max(source.width, source.height))
    const outputWidth = Math.max(1, Math.round(source.width * scale))
    const outputHeight = Math.max(1, Math.round(source.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = outputWidth
    canvas.height = outputHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Image processing is not available in this browser.')
    }
    source.draw(ctx, outputWidth, outputHeight)

    const attempts: SniffedImageType[] =
      sniffed === 'image/png'
        ? ['image/webp', 'image/png', 'image/jpeg']
        : ['image/webp', 'image/jpeg', 'image/png']
    for (const mimeType of attempts) {
      const blob = await encodeCanvas(canvas, mimeType, 0.82)
      if (blob) {
        if (blob.size > MAX_IMAGE_BYTES) {
          throw new Error(`“${file.name}” is still larger than 5 MB after optimization.`)
        }
        return {
          blob,
          mimeType,
          width: outputWidth,
          height: outputHeight,
          extension: EXTENSION_BY_TYPE[mimeType],
        }
      }
    }
    throw new Error(`“${file.name}” could not be optimized for the catalogue.`)
  } finally {
    source.close()
  }
}
