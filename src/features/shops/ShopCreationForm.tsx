import { useState, type FormEvent } from 'react'
import { errorClasses, inputClasses, labelClasses, primaryButtonClasses } from '../auth/styles'
import type { SellerAccount } from './useSellerAccounts'
import { useCreateShop, type CreatedShop } from './useShops'

interface ShopCreationFormProps {
  sellerAccounts: SellerAccount[]
  onClose: () => void
}

interface ErrorDetails {
  code?: string
  message?: string
  status?: number
}

function getErrorDetails(error: unknown): ErrorDetails {
  if (typeof error !== 'object' || error === null) {
    return {}
  }

  const candidate = error as Record<string, unknown>
  return {
    code: typeof candidate.code === 'string' ? candidate.code : undefined,
    message: typeof candidate.message === 'string' ? candidate.message : undefined,
    status: typeof candidate.status === 'number' ? candidate.status : undefined,
  }
}

function getCreationErrorMessage(error: unknown): string {
  const details = getErrorDetails(error)

  if (details.status === 401 || details.code === 'PGRST301') {
    return 'Your session has expired. Sign in again, then retry.'
  }
  if (details.status === 403 || details.code === '42501') {
    return 'You do not have permission to create a shop under this seller account.'
  }
  if (details.code === '23502' || details.code === '23514') {
    return 'Enter a valid shop name.'
  }
  if (details.code === '23505') {
    return 'A unique public URL could not be assigned. Please try again.'
  }

  return details.message ?? 'Could not create the shop. Please try again.'
}

export function ShopCreationForm({ sellerAccounts, onClose }: ShopCreationFormProps) {
  const createShop = useCreateShop()
  const [name, setName] = useState('')
  const [sellerAccountId, setSellerAccountId] = useState(
    sellerAccounts.length === 1 ? sellerAccounts[0].id : '',
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [createdShop, setCreatedShop] = useState<CreatedShop | null>(null)

  const selectedAccount = sellerAccounts.find((account) => account.id === sellerAccountId)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createShop.isPending) {
      return
    }

    setErrorMessage(null)
    const trimmedName = name.trim()

    if (!trimmedName) {
      setErrorMessage('Enter a name for your shop.')
      return
    }
    if (!selectedAccount) {
      setErrorMessage('Select a seller account for this shop.')
      return
    }

    try {
      const shop = await createShop.mutateAsync({ sellerAccountId, name: trimmedName })
      setCreatedShop(shop)
    } catch (error) {
      setErrorMessage(getCreationErrorMessage(error))
    }
  }

  const resetForAnotherShop = () => {
    setName('')
    setErrorMessage(null)
    setCreatedShop(null)
  }

  return (
    <section
      className="mb-8 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
      aria-labelledby="create-shop-heading"
    >
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h2 id="create-shop-heading" className="text-lg font-semibold">
            Create a shop
          </h2>
          <p className="mt-1 text-sm text-muted">
            Each shop has its own name and public identity. It will start as a draft.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={createShop.isPending}
          className="rounded-xl border border-line px-3 py-2 text-sm font-medium text-muted transition hover:bg-canvas hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
        >
          Close
        </button>
      </div>

      {createdShop ? (
        <div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4" role="status" aria-live="polite">
            <p className="font-semibold text-emerald-900">Shop created successfully</p>
            <p className="mt-1 text-sm text-emerald-800">
              <span className="font-medium">{createdShop.name}</span> is a draft under{' '}
              {selectedAccount?.name ?? 'your seller account'}.
            </p>
            <p className="mt-2 text-sm text-emerald-800">
              Public URL slug: <code className="font-semibold">{createdShop.slug}</code>
            </p>
          </div>
          <button
            type="button"
            onClick={resetForAnotherShop}
            className="mt-4 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-canvas"
          >
            Create another shop
          </button>
        </div>
      ) : sellerAccounts.length === 0 ? (
        <p className={errorClasses} role="alert">
          No seller account is available for shop creation. Reload your workspace and try again.
        </p>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          {sellerAccounts.length > 1 ? (
            <div>
              <label className={labelClasses} htmlFor="shop-seller-account">
                Seller account
              </label>
              <select
                id="shop-seller-account"
                className={inputClasses}
                value={sellerAccountId}
                onChange={(event) => setSellerAccountId(event.target.value)}
                disabled={createShop.isPending}
                required
              >
                <option value="">Select a seller account</option>
                {sellerAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="text-sm text-muted">
              Seller account: <span className="font-medium text-ink">{sellerAccounts[0].name}</span>
            </p>
          )}

          <div>
            <label className={labelClasses} htmlFor="shop-name">
              Shop name
            </label>
            <input
              id="shop-name"
              className={inputClasses}
              type="text"
              autoComplete="off"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={createShop.isPending}
              aria-invalid={Boolean(errorMessage)}
              aria-describedby={errorMessage ? 'shop-creation-error' : undefined}
            />
          </div>

          {errorMessage ? (
            <p id="shop-creation-error" className={errorClasses} role="alert">
              {errorMessage}
            </p>
          ) : null}

          <button
            className={`${primaryButtonClasses} sm:w-auto`}
            type="submit"
            disabled={createShop.isPending}
          >
            {createShop.isPending ? 'Creating shop…' : 'Create shop'}
          </button>
        </form>
      )}
    </section>
  )
}
