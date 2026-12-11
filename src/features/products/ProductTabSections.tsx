import { useOutletContext } from 'react-router-dom'
import { ProductImagesSection } from './ProductImagesSection'
import { ProductInventorySection } from './ProductInventorySection'
import { ProductLifecycleSection } from './ProductLifecycleSection'
import { ProductVariantsSection } from './ProductVariantsSection'
import type { ProductPageContext } from './ProductDetailPage'

export function ProductPhotosTab() {
  const { product } = useOutletContext<ProductPageContext>()
  return <ProductImagesSection product={product} />
}

export function ProductOptionsTab() {
  const { product } = useOutletContext<ProductPageContext>()
  return <ProductVariantsSection product={product} />
}

export function ProductInventoryTab() {
  const { product } = useOutletContext<ProductPageContext>()
  return <ProductInventorySection product={product} />
}

export function ProductVisibilityTab() {
  const { product, shopIsPublished } = useOutletContext<ProductPageContext>()

  if (product.status === 'deleted') {
    return <p className="text-sm text-muted">This product has been deleted and cannot change visibility.</p>
  }

  return <ProductLifecycleSection product={product} shopIsPublished={shopIsPublished} />
}
