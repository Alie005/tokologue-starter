import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/auth-context'
import { optimizeProductImage, PRODUCT_IMAGE_BUCKET } from './imageFiles'
import type {
  CatalogueProduct,
  CatalogueSort,
  ProductImageRecord,
  ProductListResult,
  ProductRecord,
  ProductStatus,
  ProductVariantRecord,
  PublicProduct,
  PublicProductImage,
  PublicProductVariant,
} from './types'

export const PRODUCT_FIELDS =
  'id, shop_id, title, description, price_minor, currency, status, published_at, archived_at, deleted_at, created_at, updated_at, platform_category_id, shop_category_id'
const IMAGE_FIELDS =
  'id, product_id, storage_path, original_filename, mime_type, size_bytes, width, height, sort_order, is_primary, status, alt_text'
const VARIANT_FIELDS =
  'id, product_id, name, sku, attributes, price_minor, currency, sort_order, is_active'

interface RawProduct {
  id: string
  shop_id: string
  title: string
  description: string | null
  price_minor: number | string
  currency: string
  status: ProductStatus
  published_at: string | null
  archived_at: string | null
  deleted_at: string | null
  created_at: string
  updated_at: string
  platform_category_id: string | null
  shop_category_id: string | null
}

interface RawCatalogueProduct extends RawProduct {
  product_id: string
  platform_category_name: string | null
  shop_category_name: string | null
  primary_image_path: string | null
  image_count: number | string
  variant_count: number | string
  min_variant_price_minor: number | string | null
  total_count: number | string
}

interface RawPublicProduct {
  product_id: string
  shop_id: string
  shop_slug: string
  title: string
  description: string | null
  price_minor: number | string
  currency: string
  published_at: string | null
  created_at: string
  platform_category_id: string | null
  platform_category_name: string | null
  shop_category_id: string | null
  shop_category_name: string | null
}

interface RawImage {
  id: string
  product_id: string
  storage_path: string
  original_filename: string | null
  mime_type: string
  size_bytes: number | string
  width: number
  height: number
  sort_order: number
  is_primary: boolean
  status: ProductImageRecord['status']
  alt_text: string | null
}

interface RawVariant {
  id: string
  product_id: string
  name: string
  sku: string | null
  attributes: Record<string, string>
  price_minor: number | string | null
  currency: string
  sort_order: number
  is_active: boolean
}

interface RawPublicImage {
  id: string
  storage_path: string
  mime_type: string
  width: number
  height: number
  sort_order: number
  is_primary: boolean
  alt_text: string | null
}

interface RawPublicVariant {
  id: string
  name: string
  sku: string | null
  attributes: Record<string, string>
  price_minor: number | string | null
  currency: string
  sort_order: number
}

function toMinorNumber(value: number | string | null): number | null {
  if (value === null) return null
  return Number(value)
}

function mapProduct(raw: RawProduct): ProductRecord {
  return {
    id: raw.id,
    shopId: raw.shop_id,
    title: raw.title,
    description: raw.description,
    priceMinor: Number(raw.price_minor),
    currency: raw.currency,
    status: raw.status,
    publishedAt: raw.published_at,
    archivedAt: raw.archived_at,
    deletedAt: raw.deleted_at,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    platformCategoryId: raw.platform_category_id,
    shopCategoryId: raw.shop_category_id,
  }
}

function mapCatalogueProduct(raw: RawCatalogueProduct): CatalogueProduct {
  return {
    ...mapProduct(raw),
    id: raw.product_id,
    platformCategoryName: raw.platform_category_name,
    shopCategoryName: raw.shop_category_name,
    primaryImagePath: raw.primary_image_path,
    imageCount: Number(raw.image_count),
    variantCount: Number(raw.variant_count),
    minVariantPriceMinor: toMinorNumber(raw.min_variant_price_minor),
  }
}

function mapImage(raw: RawImage): ProductImageRecord {
  return {
    id: raw.id,
    productId: raw.product_id,
    storagePath: raw.storage_path,
    originalFilename: raw.original_filename,
    mimeType: raw.mime_type,
    sizeBytes: Number(raw.size_bytes),
    width: raw.width,
    height: raw.height,
    sortOrder: raw.sort_order,
    isPrimary: raw.is_primary,
    status: raw.status,
    altText: raw.alt_text,
  }
}

function mapVariant(raw: RawVariant): ProductVariantRecord {
  return {
    id: raw.id,
    productId: raw.product_id,
    name: raw.name,
    sku: raw.sku,
    attributes: raw.attributes ?? {},
    priceMinor: toMinorNumber(raw.price_minor),
    currency: raw.currency,
    sortOrder: raw.sort_order,
    isActive: raw.is_active,
  }
}

export interface CatalogueFilters {
  search?: string
  status?: ProductStatus | 'all'
  platformCategoryId?: string | null
  shopCategoryId?: string | null
  sort?: CatalogueSort
  page?: number
  pageSize?: number
}

function catalogueArgs(filters: CatalogueFilters, pageSize: number, page: number) {
  return {
    p_search: filters.search?.trim() ? filters.search.trim() : null,
    p_sort: filters.sort ?? 'newest',
    p_limit: pageSize,
    p_offset: page * pageSize,
  }
}

export function useSellerCatalogue(shopId: string, filters: CatalogueFilters = {}) {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const page = filters.page ?? 0
  const pageSize = filters.pageSize ?? 24

  return useQuery({
    queryKey: [
      'seller-catalogue',
      userId,
      shopId,
      filters.search ?? '',
      filters.status ?? 'all',
      filters.platformCategoryId ?? null,
      filters.shopCategoryId ?? null,
      filters.sort ?? 'newest',
      page,
      pageSize,
    ],
    enabled: Boolean(userId) && Boolean(shopId) && Boolean(supabase),
    queryFn: async (): Promise<ProductListResult> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      if (!userId) throw new Error('You must be signed in to view products.')
      const { data, error } = await supabase.rpc('list_seller_products', {
        p_shop_id: shopId,
        p_status: filters.status && filters.status !== 'all' ? filters.status : null,
        p_platform_category_id: filters.platformCategoryId ?? null,
        p_shop_category_id: filters.shopCategoryId ?? null,
        ...catalogueArgs(filters, pageSize, page),
      })
      if (error) throw error
      const rows = (data as RawCatalogueProduct[] | null) ?? []
      return {
        products: rows.map(mapCatalogueProduct),
        totalCount: rows.length > 0 ? Number(rows[0].total_count) : 0,
      }
    },
  })
}

export function usePublicCatalogue(slug: string, filters: CatalogueFilters = {}) {
  const page = filters.page ?? 0
  const pageSize = filters.pageSize ?? 24

  return useQuery({
    queryKey: [
      'public-catalogue',
      slug,
      filters.search ?? '',
      filters.platformCategoryId ?? null,
      filters.shopCategoryId ?? null,
      filters.sort ?? 'newest',
      page,
      pageSize,
    ],
    enabled: Boolean(slug) && Boolean(supabase),
    queryFn: async (): Promise<ProductListResult> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.rpc('list_public_products', {
        p_shop_slug: slug,
        p_platform_category_id: filters.platformCategoryId ?? null,
        p_shop_category_id: filters.shopCategoryId ?? null,
        ...catalogueArgs(filters, pageSize, page),
      })
      if (error) throw error
      const rows = (data as RawCatalogueProduct[] | null) ?? []
      return {
        products: rows.map(mapCatalogueProduct),
        totalCount: rows.length > 0 ? Number(rows[0].total_count) : 0,
      }
    },
  })
}

export function useProduct(productId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['product', userId, productId],
    enabled: Boolean(userId) && Boolean(productId) && Boolean(supabase),
    queryFn: async (): Promise<ProductRecord> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      if (!userId) throw new Error('You must be signed in to view this product.')
      const { data, error } = await supabase
        .from('products')
        .select(PRODUCT_FIELDS)
        .eq('id', productId)
        .maybeSingle()
      if (error) throw error
      if (!data) {
        throw new Error('This product was not found or you do not have permission to access it.')
      }
      return mapProduct(data as RawProduct)
    },
  })
}

export function useProductImages(productId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['product-images', userId, productId],
    enabled: Boolean(userId) && Boolean(productId) && Boolean(supabase),
    queryFn: async (): Promise<ProductImageRecord[]> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase
        .from('product_images')
        .select(IMAGE_FIELDS)
        .eq('product_id', productId)
        .order('is_primary', { ascending: false })
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
      if (error) throw error
      return ((data as RawImage[] | null) ?? []).map(mapImage)
    },
  })
}

export function useProductVariants(productId: string) {
  const { user } = useAuth()
  const userId = user?.id ?? ''

  return useQuery({
    queryKey: ['product-variants', userId, productId],
    enabled: Boolean(userId) && Boolean(productId) && Boolean(supabase),
    queryFn: async (): Promise<ProductVariantRecord[]> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase
        .from('product_variants')
        .select(VARIANT_FIELDS)
        .eq('product_id', productId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
      if (error) throw error
      return ((data as RawVariant[] | null) ?? []).map(mapVariant)
    },
  })
}

export function useSignedImageUrls(paths: string[]) {
  const uniquePaths = [...new Set(paths.filter(Boolean))].sort()

  return useQuery({
    queryKey: ['signed-image-urls', uniquePaths.join('|')],
    enabled: Boolean(supabase) && uniquePaths.length > 0,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Record<string, string>> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.storage
        .from(PRODUCT_IMAGE_BUCKET)
        .createSignedUrls(uniquePaths, 3600)
      if (error) throw error
      const urls: Record<string, string> = {}
      for (const entry of data ?? []) {
        if (entry.signedUrl && entry.path && !entry.error) {
          urls[entry.path] = entry.signedUrl
        }
      }
      return urls
    },
  })
}

export interface CreateProductInput {
  shopId: string
  title: string
  description: string | null
  priceMinor: number
  platformCategoryId: string | null
  shopCategoryId: string | null
}

export function useCreateProduct() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: CreateProductInput): Promise<ProductRecord> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      if (!input.shopId) throw new Error('Select a shop for this product.')
      const title = input.title.trim()
      if (!title) throw new Error('Enter a product title.')
      if (!Number.isInteger(input.priceMinor) || input.priceMinor < 0) {
        throw new Error('Enter a valid KES price.')
      }
      const { data, error } = await supabase
        .from('products')
        .insert({
          shop_id: input.shopId,
          title,
          description: input.description?.trim() ? input.description : null,
          price_minor: input.priceMinor,
          currency: 'KES',
          status: 'draft',
          platform_category_id: input.platformCategoryId,
          shop_category_id: input.shopCategoryId,
        })
        .select(PRODUCT_FIELDS)
        .single()
      if (error) throw error
      if (!data) throw new Error('Product creation did not return a product.')
      return mapProduct(data as RawProduct)
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['seller-catalogue'] })
    },
  })
}

export interface UpdateProductInput extends Omit<CreateProductInput, 'shopId'> {
  productId: string
}

export function useUpdateProduct() {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: UpdateProductInput): Promise<ProductRecord> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const title = input.title.trim()
      if (!title) throw new Error('Enter a product title.')
      if (!Number.isInteger(input.priceMinor) || input.priceMinor < 0) {
        throw new Error('Enter a valid KES price.')
      }
      const { data, error } = await supabase
        .from('products')
        .update({
          title,
          description: input.description?.trim() ? input.description : null,
          price_minor: input.priceMinor,
          platform_category_id: input.platformCategoryId,
          shop_category_id: input.shopCategoryId,
        })
        .eq('id', input.productId)
        .select(PRODUCT_FIELDS)
        .maybeSingle()
      if (error) throw error
      if (!data) {
        throw new Error('This product was not found or you do not have permission to edit it.')
      }
      return mapProduct(data as RawProduct)
    },
    onSuccess: async (product) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['product', userId, product.id] }),
        queryClient.invalidateQueries({ queryKey: ['seller-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-product'] }),
      ])
    },
  })
}

export function useSetProductStatus() {
  const { user } = useAuth()
  const userId = user?.id ?? ''
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      productId,
      status,
    }: {
      productId: string
      status: ProductStatus
    }): Promise<ProductRecord> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      if (status === 'deleted') {
        throw new Error('Use the delete action for this product.')
      }
      const { data, error } = await supabase
        .from('products')
        .update({ status })
        .eq('id', productId)
        .select(PRODUCT_FIELDS)
        .maybeSingle()
      if (error) throw error
      if (!data) {
        throw new Error('This product was not found or you do not have permission to change it.')
      }
      return mapProduct(data as RawProduct)
    },
    onSuccess: async (product) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['product', userId, product.id] }),
        queryClient.invalidateQueries({ queryKey: ['seller-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-product'] }),
      ])
    },
  })
}

export function useDeleteProduct() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ productId }: { productId: string }) => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { error } = await supabase.rpc('seller_delete_product', { p_product_id: productId })
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['product'] }),
        queryClient.invalidateQueries({ queryKey: ['seller-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-product'] }),
      ])
    },
  })
}

function randomImageId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  const hex = (length: number) =>
    Array.from({ length }, () => Math.floor(Math.random() * 16).toString(16)).join('')
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${hex(4)}-${hex(12)}`
}

export interface UploadProductImageInput {
  product: ProductRecord
  file: File
  isPrimary?: boolean
  sortOrder?: number
}

export function useUploadProductImage() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: UploadProductImageInput): Promise<ProductImageRecord> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const optimized = await optimizeProductImage(input.file)
      const imageId = randomImageId()
      const storagePath = `${input.product.shopId}/${input.product.id}/${imageId}.${optimized.extension}`

      const { error: uploadError } = await supabase.storage
        .from(PRODUCT_IMAGE_BUCKET)
        .upload(storagePath, optimized.blob, {
          contentType: optimized.mimeType,
          upsert: false,
        })
      if (uploadError) throw uploadError

      const { data, error } = await supabase
        .from('product_images')
        .insert({
          id: imageId,
          product_id: input.product.id,
          storage_bucket: PRODUCT_IMAGE_BUCKET,
          storage_path: storagePath,
          original_filename: input.file.name,
          mime_type: optimized.mimeType,
          size_bytes: optimized.blob.size,
          width: optimized.width,
          height: optimized.height,
          sort_order: input.sortOrder ?? 0,
          is_primary: input.isPrimary ?? false,
          status: 'ready',
        })
        .select(IMAGE_FIELDS)
        .single()

      if (error) {
        // Best-effort cleanup so a failed metadata insert leaves no orphan object.
        try {
          await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove([storagePath])
        } catch {
          // The database rejected the row; an unreferenced private object is harmless.
        }
        throw error
      }
      if (!data) throw new Error('Image upload did not return an image record.')
      return mapImage(data as RawImage)
    },
    onSuccess: async (_image, input) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['product-images'] }),
        queryClient.invalidateQueries({ queryKey: ['product'] }),
        queryClient.invalidateQueries({ queryKey: ['seller-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-product'] }),
        void input
      ])
    },
  })
}

export function useDeleteProductImage() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (image: ProductImageRecord) => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { error } = await supabase.from('product_images').delete().eq('id', image.id)
      if (error) throw error
      try {
        await supabase.storage.from(PRODUCT_IMAGE_BUCKET).remove([image.storagePath])
      } catch {
        // Row is gone; an unreferenced private object is not publicly reachable.
      }
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['product-images'] }),
        queryClient.invalidateQueries({ queryKey: ['seller-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-catalogue'] }),
      ])
    },
  })
}

export function useSetPrimaryProductImage() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ imageId }: { imageId: string }) => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { error } = await supabase
        .from('product_images')
        .update({ is_primary: true })
        .eq('id', imageId)
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['product-images'] }),
        queryClient.invalidateQueries({ queryKey: ['seller-catalogue'] }),
      ])
    },
  })
}

export function useReorderProductImage() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ imageId, sortOrder }: { imageId: string; sortOrder: number }) => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { error } = await supabase
        .from('product_images')
        .update({ sort_order: sortOrder })
        .eq('id', imageId)
      if (error) throw error
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['product-images'] })
    },
  })
}

export interface VariantInput {
  productId: string
  name: string
  sku: string | null
  attributes: Record<string, string>
  priceMinor: number | null
  sortOrder: number
  isActive: boolean
}

export function useCreateVariant() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: VariantInput): Promise<ProductVariantRecord> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase
        .from('product_variants')
        .insert({
          product_id: input.productId,
          name: input.name.trim(),
          sku: input.sku?.trim() ? input.sku.trim() : null,
          attributes: input.attributes,
          price_minor: input.priceMinor,
          currency: 'KES',
          sort_order: input.sortOrder,
          is_active: input.isActive,
        })
        .select(VARIANT_FIELDS)
        .single()
      if (error) throw error
      if (!data) throw new Error('Variant creation did not return a variant.')
      return mapVariant(data as RawVariant)
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['product-variants'] }),
        queryClient.invalidateQueries({ queryKey: ['seller-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-catalogue'] }),
      ])
    },
  })
}

export function useUpdateVariant() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({
      variantId,
      input,
    }: {
      variantId: string
      input: VariantInput
    }): Promise<ProductVariantRecord> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase
        .from('product_variants')
        .update({
          name: input.name.trim(),
          sku: input.sku?.trim() ? input.sku.trim() : null,
          attributes: input.attributes,
          price_minor: input.priceMinor,
          sort_order: input.sortOrder,
          is_active: input.isActive,
        })
        .eq('id', variantId)
        .select(VARIANT_FIELDS)
        .maybeSingle()
      if (error) throw error
      if (!data) {
        throw new Error('This variant was not found or you do not have permission to edit it.')
      }
      return mapVariant(data as RawVariant)
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['product-variants'] }),
        queryClient.invalidateQueries({ queryKey: ['seller-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-catalogue'] }),
      ])
    },
  })
}

export function useDeleteVariant() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ variantId }: { variantId: string }) => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { error } = await supabase.from('product_variants').delete().eq('id', variantId)
      if (error) throw error
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['product-variants'] }),
        queryClient.invalidateQueries({ queryKey: ['seller-catalogue'] }),
        queryClient.invalidateQueries({ queryKey: ['public-catalogue'] }),
      ])
    },
  })
}

export function usePublicProduct(slug: string, productId: string) {
  return useQuery({
    queryKey: ['public-product', slug, productId],
    enabled: Boolean(slug) && Boolean(productId) && Boolean(supabase),
    queryFn: async (): Promise<PublicProduct | null> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.rpc('get_public_product', {
        p_shop_slug: slug,
        p_product_id: productId,
      })
      if (error) throw error
      const row = ((data as RawPublicProduct[] | null) ?? [])[0]
      if (!row) return null
      return {
        id: row.product_id,
        shopId: row.shop_id,
        shopSlug: row.shop_slug,
        title: row.title,
        description: row.description,
        priceMinor: Number(row.price_minor),
        currency: row.currency,
        publishedAt: row.published_at,
        createdAt: row.created_at,
        platformCategoryId: row.platform_category_id,
        platformCategoryName: row.platform_category_name,
        shopCategoryId: row.shop_category_id,
        shopCategoryName: row.shop_category_name,
      }
    },
  })
}

export function usePublicProductImages(slug: string, productId: string) {
  return useQuery({
    queryKey: ['public-product-images', slug, productId],
    enabled: Boolean(slug) && Boolean(productId) && Boolean(supabase),
    queryFn: async (): Promise<PublicProductImage[]> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.rpc('list_public_product_images', {
        p_shop_slug: slug,
        p_product_id: productId,
      })
      if (error) throw error
      return ((data as RawPublicImage[] | null) ?? []).map((raw) => ({
        id: raw.id,
        storagePath: raw.storage_path,
        mimeType: raw.mime_type,
        width: raw.width,
        height: raw.height,
        sortOrder: raw.sort_order,
        isPrimary: raw.is_primary,
        altText: raw.alt_text,
      }))
    },
  })
}

export function usePublicProductVariants(slug: string, productId: string) {
  return useQuery({
    queryKey: ['public-product-variants', slug, productId],
    enabled: Boolean(slug) && Boolean(productId) && Boolean(supabase),
    queryFn: async (): Promise<PublicProductVariant[]> => {
      if (!supabase) throw new Error('Supabase is not configured.')
      const { data, error } = await supabase.rpc('list_public_product_variants', {
        p_shop_slug: slug,
        p_product_id: productId,
      })
      if (error) throw error
      return ((data as RawPublicVariant[] | null) ?? []).map((raw) => ({
        id: raw.id,
        name: raw.name,
        sku: raw.sku,
        attributes: raw.attributes ?? {},
        priceMinor: toMinorNumber(raw.price_minor),
        currency: raw.currency,
        sortOrder: raw.sort_order,
      }))
    },
  })
}
