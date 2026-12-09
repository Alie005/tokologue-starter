import { useState } from 'react'
import { Check, Copy, Store } from 'lucide-react'
import type { SellerAccount } from './useSellerAccounts'

interface SellerIdCardProps {
  sellerAccounts: SellerAccount[]
  isLoading?: boolean
}

export function SellerIdCard({ sellerAccounts, isLoading = false }: SellerIdCardProps) {
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const selectedAccount =
    sellerAccounts.find((account) => account.id === selectedAccountId) ?? sellerAccounts[0]

  async function copySellerId() {
    if (!selectedAccount?.sellerId) {
      return
    }

    try {
      await navigator.clipboard.writeText(selectedAccount.sellerId)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('error')
    }
  }

  return (
    <section
      aria-labelledby="seller-id-heading"
      className="mb-7 rounded-2xl border border-line bg-white p-5 shadow-soft md:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-brand">
            <Store size={17} />
            <h2 id="seller-id-heading" className="text-sm font-semibold text-ink">
              Seller ID
            </h2>
          </div>
          {isLoading ? (
            <p className="text-sm text-muted" role="status">Loading Seller ID…</p>
          ) : selectedAccount ? (
            <>
              {sellerAccounts.length > 1 ? (
                <div className="mb-3">
                  <label
                    className="mb-1 block text-xs font-medium text-muted"
                    htmlFor="seller-id-account"
                  >
                    Seller account
                  </label>
                  <select
                    id="seller-id-account"
                    className="rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
                    value={selectedAccount.id}
                    onChange={(event) => {
                      setSelectedAccountId(event.target.value)
                      setCopyStatus('idle')
                    }}
                  >
                    {sellerAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <p className="mb-2 text-xs text-muted">
                  Seller account: <span className="font-medium text-ink">{selectedAccount.name}</span>
                </p>
              )}
              {selectedAccount.sellerId ? (
                <p className="font-mono text-lg font-semibold tracking-wide text-ink">
                  {selectedAccount.sellerId}
                </p>
              ) : (
                <p className="text-sm text-muted">Seller ID is currently unavailable.</p>
              )}
            </>
          ) : (
            <p className="text-sm text-muted">Seller ID is currently unavailable.</p>
          )}
          {copyStatus === 'copied' ? (
            <p className="mt-2 text-xs font-medium text-green-700" role="status">
              Seller ID copied.
            </p>
          ) : null}
          {copyStatus === 'error' ? (
            <p className="mt-2 text-xs text-red-700" role="alert">
              Could not copy Seller ID. Please copy it manually.
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={copySellerId}
          disabled={isLoading || !selectedAccount?.sellerId}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-50"
        >
          {copyStatus === 'copied' ? <Check size={16} /> : <Copy size={16} />}
          Copy Seller ID
        </button>
      </div>
    </section>
  )
}
