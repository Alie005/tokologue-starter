import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useToast } from '../../components/feedback/toast-context'
import { errorClasses, inputClasses, labelClasses, primaryButtonClasses } from '../auth/styles'
import { getShopErrorMessage } from './shopErrors'
import { ShopEditForm } from './ShopEditForm'
import type { SellerAccount } from './useSellerAccounts'
import { useShopBySlug, type ShopRecord } from './useShops'

interface ShopLookupFormProps {
  sellerAccounts: SellerAccount[]
}

interface LookupRequest {
  sellerAccountId: string
  slug: string
}

export function ShopLookupForm({ sellerAccounts }: ShopLookupFormProps) {
  const toast = useToast()
  const toastedKeyRef = useRef<string | null>(null)
  const [sellerAccountId, setSellerAccountId] = useState(
    sellerAccounts.length === 1 ? sellerAccounts[0].id : '',
  )
  const [slug, setSlug] = useState('')
  const [lookupRequest, setLookupRequest] = useState<LookupRequest | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [savedShop, setSavedShop] = useState<ShopRecord | null>(null)
  const [isEditorClosed, setIsEditorClosed] = useState(false)

  const shopQuery = useShopBySlug(
    lookupRequest?.sellerAccountId ?? '',
    lookupRequest?.slug ?? '',
  )
  const matchedShop = savedShop ?? shopQuery.data ?? null
  const selectedAccount = sellerAccounts.find(
    (account) => account.id === (lookupRequest?.sellerAccountId ?? sellerAccountId),
  )

  useEffect(() => {
    if (!lookupRequest) return
    if (shopQuery.isError) {
      const message = getShopErrorMessage(shopQuery.error, 'find')
      const key = `error:${lookupRequest.sellerAccountId}:${lookupRequest.slug}:${message}`
      if (toastedKeyRef.current !== key) {
        toastedKeyRef.current = key
        toast.error(message)
      }
    } else if (shopQuery.isSuccess && !shopQuery.data) {
      const key = `notfound:${lookupRequest.sellerAccountId}:${lookupRequest.slug}`
      if (toastedKeyRef.current !== key) {
        toastedKeyRef.current = key
        toast.error("Shop not found or you don't have access.")
      }
    }
  }, [lookupRequest, shopQuery.data, shopQuery.error, shopQuery.isError, shopQuery.isSuccess, toast])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage(null)
    setSavedShop(null)
    setIsEditorClosed(false)

    if (!sellerAccountId) {
      setErrorMessage('Select a seller account.')
      return
    }

    const trimmedSlug = slug.trim()
    if (!trimmedSlug) {
      setErrorMessage('Enter the shop URL slug.')
      return
    }

    setLookupRequest({ sellerAccountId, slug: trimmedSlug })
  }

  return (
    <section
      className="mb-8 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
      aria-labelledby="find-shop-heading"
    >
      <div className="mb-5">
        <h2 id="find-shop-heading" className="text-lg font-semibold">
          Find existing shop
        </h2>
        <p className="mt-1 text-sm text-muted">
          Enter a shop&apos;s public URL slug to retrieve it for editing.
        </p>
      </div>

      {sellerAccounts.length === 0 ? (
        <p className={errorClasses} role="alert">
          No seller account is available.
        </p>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          {sellerAccounts.length > 1 ? (
            <div>
              <label className={labelClasses} htmlFor="find-shop-account">
                Seller account
              </label>
              <select
                id="find-shop-account"
                className={inputClasses}
                value={sellerAccountId}
                onChange={(event) => setSellerAccountId(event.target.value)}
                disabled={shopQuery.isFetching}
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
              Seller account:{' '}
              <span className="font-medium text-ink">{sellerAccounts[0].name}</span>
            </p>
          )}

          <div>
            <label className={labelClasses} htmlFor="find-shop-slug">
              Public URL slug
            </label>
            <input
              id="find-shop-slug"
              className={inputClasses}
              type="text"
              autoComplete="off"
              required
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
              disabled={shopQuery.isFetching}
              placeholder="your-shop-slug"
            />
          </div>

          {errorMessage ? (
            <p className={errorClasses} role="alert">{errorMessage}</p>
          ) : null}

          <button
            className={`${primaryButtonClasses} sm:w-auto`}
            type="submit"
            disabled={shopQuery.isFetching}
          >
            {shopQuery.isFetching ? 'Finding shop…' : 'Find shop'}
          </button>
        </form>
      )}

      {lookupRequest && shopQuery.isLoading ? (
        <p role="status" className="mt-4 text-sm text-muted">Searching for shop…</p>
      ) : null}
      {lookupRequest && shopQuery.data ? (
        isEditorClosed ? (
          <div className="mt-5">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4" role="status" aria-live="polite">
              <p className="font-semibold text-emerald-900">
                {savedShop ? 'Shop updated successfully' : 'Shop found'}
              </p>
              <p className="mt-1 text-sm text-emerald-800">
                <span className="font-medium">{matchedShop?.name}</span>
                {selectedAccount ? ` under ${selectedAccount.name}` : ''}.
              </p>
              <p className="mt-2 text-sm text-emerald-800">
                Public URL slug: <code className="font-semibold">{matchedShop?.slug}</code>
              </p>
              {matchedShop?.description ? (
                <p className="mt-2 text-sm text-emerald-800">{matchedShop.description}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => {
                setSavedShop(null)
                setIsEditorClosed(false)
              }}
              className="mt-4 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-canvas"
            >
              Edit shop
            </button>
          </div>
        ) : (
          <div className="mt-5">
            <ShopEditForm
              shopId={shopQuery.data.id}
              onClose={() => setIsEditorClosed(true)}
              onSaved={(shop) => {
                setSavedShop(shop)
                setIsEditorClosed(true)
              }}
            />
          </div>
        )
      ) : null}
    </section>
  )
}
