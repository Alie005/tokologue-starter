import { useNavigate, useParams } from 'react-router-dom'
import { useToast } from '../../components/feedback/toast-context'
import { ShopEditForm } from './ShopEditForm'
import { useShop } from './useShops'

export function ShopDetailsTab() {
  const { shopId = '' } = useParams()
  const shopQuery = useShop(shopId)
  const toast = useToast()
  const navigate = useNavigate()
  const shop = shopQuery.data ?? null

  return (
    <div className="mx-auto w-full max-w-2xl">
      <p className="mb-4 text-sm text-muted">Changing the name does not change your shop link.</p>
      <ShopEditForm
        shopId={shopId}
        onClose={() => navigate(`/workspace/shops/${shopId}`)}
        onSaved={(updatedShop) => {
          toast.success(`${updatedShop.name} was saved.`)
          void shopQuery.refetch()
        }}
      />
      {shop?.status === 'suspended' ? (
        <p className="mt-4 text-sm text-muted">This shop is suspended, so changes may not be saved.</p>
      ) : null}
    </div>
  )
}
