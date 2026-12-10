import { Navigate, useParams } from 'react-router-dom'
import { BrandLoader } from '../../components/brand/BrandLoader'
import { ErrorState } from '../../components/feedback/ErrorState'
import { useProduct } from './useProducts'

/** Old `/workspace/products/:id` links keep working once the product's shop is known. */
export function LegacyProductRedirect() {
  const { productId = '' } = useParams()
  const productQuery = useProduct(productId)

  if (productQuery.isLoading) {
    return <BrandLoader inline />
  }

  if (productQuery.isError || !productQuery.data) {
    return (
      <div className="mx-auto max-w-md py-10">
        <ErrorState
          title="Product not found"
          message="This product was not found, or you do not have permission to access it."
          onRetry={() => void productQuery.refetch()}
        />
      </div>
    )
  }

  const { shopId, id } = productQuery.data
  return <Navigate to={`/workspace/shops/${shopId}/products/${id}/details`} replace />
}
