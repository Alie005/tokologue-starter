import { useEffect, useState, type FormEvent } from 'react'
import { errorClasses, inputClasses, labelClasses, primaryButtonClasses } from '../auth/styles'
import { getShopErrorMessage } from './shopErrors'
import { useShop, useUpdateShop, type ShopRecord } from './useShops'

interface ShopEditFormProps {
  shopId: string
  onClose: () => void
  onSaved: (shop: ShopRecord) => void
}

export function ShopEditForm({ shopId, onClose, onSaved }: ShopEditFormProps) {
  const shopQuery = useShop(shopId)
  const updateShop = useUpdateShop()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (shopQuery.data) {
      setName(shopQuery.data.name)
      setDescription(shopQuery.data.description ?? '')
    }
  }, [shopQuery.data])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (updateShop.isPending) {
      return
    }

    setErrorMessage(null)
    const trimmedName = name.trim()
    if (!trimmedName) {
      setErrorMessage('Enter a name for your shop.')
      return
    }

    try {
      const updatedShop = await updateShop.mutateAsync({
        shopId,
        name: trimmedName,
        description: description.trim() ? description : null,
      })
      onSaved(updatedShop)
    } catch (error) {
      setErrorMessage(getShopErrorMessage(error, 'edit'))
    }
  }

  return (
    <section
      className="rounded-xl border border-line bg-canvas p-4 md:p-5"
      aria-labelledby="edit-shop-heading"
    >
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h3 id="edit-shop-heading" className="font-semibold">
            Edit shop
          </h3>
          <p className="mt-1 text-sm text-muted">Update this shop&apos;s name and description.</p>
          {shopQuery.data?.status === 'draft' ? (
            <p role="note" className="mt-2 text-sm text-amber-800">
              Draft — only authorized sellers can access this shop. It will not appear publicly
              until it is published.
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={updateShop.isPending}
          className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-medium text-muted transition hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
        >
          Cancel
        </button>
      </div>

      {shopQuery.isLoading ? (
        <p role="status" className="text-sm text-muted">Loading shop details…</p>
      ) : shopQuery.isError ? (
        <div>
          <p role="alert" className={errorClasses}>
            {getShopErrorMessage(shopQuery.error, 'edit')}
          </p>
          <button
            type="button"
            onClick={() => void shopQuery.refetch()}
            disabled={shopQuery.isFetching}
            className="mt-3 rounded-xl border border-line bg-white px-3 py-2 text-sm font-medium text-muted transition hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
          >
            {shopQuery.isFetching ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      ) : shopQuery.data ? (
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          <div>
            <label className={labelClasses} htmlFor="edit-shop-name">
              Shop name
            </label>
            <input
              id="edit-shop-name"
              className={inputClasses}
              type="text"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={updateShop.isPending}
              aria-invalid={Boolean(errorMessage)}
              aria-describedby={errorMessage ? 'edit-shop-error' : undefined}
            />
          </div>

          <div>
            <label className={labelClasses} htmlFor="edit-shop-description">
              Description <span className="font-normal text-muted">(optional)</span>
            </label>
            <textarea
              id="edit-shop-description"
              className={`${inputClasses} min-h-28 resize-y`}
              rows={4}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              disabled={updateShop.isPending}
            />
          </div>

          {errorMessage ? (
            <p id="edit-shop-error" className={errorClasses} role="alert">
              {errorMessage}
            </p>
          ) : null}

          <button
            className={`${primaryButtonClasses} sm:w-auto`}
            type="submit"
            disabled={updateShop.isPending}
          >
            {updateShop.isPending ? 'Saving changes…' : 'Save changes'}
          </button>
        </form>
      ) : (
        <p className={errorClasses} role="alert">
          This shop could not be loaded.
        </p>
      )}
    </section>
  )
}
