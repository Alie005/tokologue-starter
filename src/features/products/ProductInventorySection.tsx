import { useState } from 'react'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { Drawer } from '../../components/ui/Drawer'
import { useToast } from '../../components/feedback/toast-context'
import { errorClasses, inputClasses, labelClasses } from '../auth/styles'
import { CataloguePagination } from './CataloguePagination'
import {
  formatInventoryEventChange,
  inventoryEventLabel,
  resultingQuantity,
  stockStatusForItem,
  validateStockAdjustment,
} from './inventory'
import { getProductErrorMessage } from './productErrors'
import { useProductVariants } from './useProducts'
import {
  useAdjustInventory,
  useInventoryEvents,
  useProductInventory,
  useSetInventoryTracking,
} from './useInventory'
import type { InventoryItemRecord, ProductRecord } from './types'

interface ProductInventorySectionProps {
  product: ProductRecord
}

function StockChip({ item }: { item: InventoryItemRecord }) {
  const status = stockStatusForItem(item)
  const tone =
    status.kind === 'in-stock'
      ? 'bg-green-100 text-green-800'
      : status.kind === 'out-of-stock'
        ? 'bg-red-100 text-red-800'
        : 'bg-slate-100 text-slate-600'
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>
      {status.label}
    </span>
  )
}

function InventoryEventHistory({ itemId }: { itemId: string }) {
  const eventsQuery = useInventoryEvents(itemId)
  if (eventsQuery.isLoading) {
    return <p className="mt-2 text-xs text-muted" role="status">Loading stock history…</p>
  }
  if (eventsQuery.isError) {
    return (
      <p role="alert" className="mt-2 text-xs text-red-700">
        {getProductErrorMessage(eventsQuery.error, 'Could not load stock history.')}
      </p>
    )
  }
  const events = eventsQuery.data ?? []
  if (events.length === 0) {
    return <p className="mt-2 text-xs text-muted">No stock activity recorded yet.</p>
  }
  return (
    <ul className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1 [scrollbar-gutter:stable]">
      {events.map((event) => (
        <li key={event.id} className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
          <span className="font-semibold text-ink">{inventoryEventLabel(event)}</span>
          <span>{formatInventoryEventChange(event)}</span>
          {event.reason ? <span>· “{event.reason}”</span> : null}
          {event.actorKind === 'system' ? <span>· System</span> : null}
          <span>· {new Date(event.createdAt).toLocaleString()}</span>
        </li>
      ))}
    </ul>
  )
}

interface SubjectRowProps {
  subjectLabel: string
  product: ProductRecord
  variantId: string | null
  item: InventoryItemRecord | null
  canMutate: boolean
  onAdjust: (item: InventoryItemRecord) => void
  onError: (message: string) => void
}

function InventorySubjectRow({ subjectLabel, product, variantId, item, canMutate, onAdjust, onError }: SubjectRowProps) {
  const toast = useToast()
  const setTracking = useSetInventoryTracking()
  const [isSettingUp, setIsSettingUp] = useState(false)
  const [initialQuantityText, setInitialQuantityText] = useState('')
  const [showToCustomers, setShowToCustomers] = useState(false)
  const [isConfirmingDisable, setIsConfirmingDisable] = useState(false)

  const runTracking = async (parts: {
    isTracked: boolean
    initialQuantity: number | null
    showStockToCustomers: boolean
    successMessage: string
  }) => {
    try {
      await setTracking.mutateAsync({
        productId: product.id,
        variantId,
        isTracked: parts.isTracked,
        initialQuantity: parts.initialQuantity,
        showStockToCustomers: parts.showStockToCustomers,
      })
      setIsSettingUp(false)
      toast.success(parts.successMessage)
    } catch (mutationError) {
      onError(getProductErrorMessage(mutationError, 'Could not update stock tracking.'))
    }
  }

  const submitSetup = () => {
    const quantity = Number(initialQuantityText)
    if (!Number.isInteger(quantity) || quantity < 0) {
      onError('Enter an initial stock quantity of 0 or more.')
      return
    }
    void runTracking({
      isTracked: true,
      initialQuantity: quantity,
      showStockToCustomers: showToCustomers,
      successMessage: item ? 'Stock tracking enabled.' : 'Stock tracking set up.',
    })
  }

  return (
    <div className="px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-ink">{subjectLabel}</p>
        {item ? <StockChip item={item} /> : null}
      </div>

      {!item ? (
        <p className="mt-1 text-sm text-muted">Stock is not being counted for this item yet.</p>
      ) : item.isTracked ? (
        <p className="mt-1 text-sm text-muted">
          {item.quantityOnHand === 0
            ? 'Tracked stock is at zero — this item is out of stock for customers but stays listed.'
            : `${item.quantityOnHand} counted in stock.`}
        </p>
      ) : (
        <p className="mt-1 text-sm text-muted">Explicitly untracked — quantities are not counted and this is not the same as zero stock.</p>
      )}

      {item ? <InventoryEventHistory itemId={item.id} /> : null}

      {canMutate ? (
        <div className="mt-3 space-y-3">
          {item?.isTracked ? (
            <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0 accent-brand"
                checked={item.showStockToCustomers}
                disabled={setTracking.isPending}
                onChange={(event) =>
                  void runTracking({
                    isTracked: true,
                    initialQuantity: item.quantityOnHand,
                    showStockToCustomers: event.target.checked,
                    successMessage: event.target.checked
                      ? 'Customers will now see the exact quantity.'
                      : 'Exact quantity hidden from customers.',
                  })
                }
              />
              Show exact quantity to customers
            </label>
          ) : null}

          {isSettingUp ? (
            <div className="space-y-3 rounded-xl bg-canvas p-4">
              <div>
                <label className={labelClasses} htmlFor={`initial-qty-${item?.id ?? subjectLabel}`}>
                  Initial stock quantity
                </label>
                <input
                  id={`initial-qty-${item?.id ?? subjectLabel}`}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  className={inputClasses}
                  value={initialQuantityText}
                  onChange={(event) => setInitialQuantityText(event.target.value)}
                  placeholder="e.g. 25"
                />
              </div>
              <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
                <input
                  type="checkbox"
                  className="h-5 w-5 shrink-0 accent-brand"
                  checked={showToCustomers}
                  onChange={(event) => setShowToCustomers(event.target.checked)}
                />
                Show exact quantity to customers
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={submitSetup}
                  disabled={setTracking.isPending}
                  className="inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
                >
                  {setTracking.isPending ? 'Saving…' : item ? 'Enable tracking' : 'Start tracking'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsSettingUp(false)}
                  disabled={setTracking.isPending}
                  className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-60"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {item?.isTracked ? (
                <>
                  <button
                    type="button"
                    onClick={() => onAdjust(item)}
                    className="inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark"
                  >
                    Adjust stock
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsConfirmingDisable(true)}
                    className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
                  >
                    Stop tracking
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsSettingUp(true)}
                  className="inline-flex min-h-11 items-center rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-ink hover:bg-canvas"
                >
                  {item ? 'Enable tracking' : 'Track stock'}
                </button>
              )}
            </div>
          )}
        </div>
      ) : null}

      {isConfirmingDisable && item ? (
        <ConfirmDialog
          open
          title={`Stop tracking ${subjectLabel}?`}
          description="The current quantity will be cleared and this item will become untracked. Past stock history is kept. You can re-enable tracking later with a new starting quantity."
          confirmLabel={setTracking.isPending ? 'Stopping…' : 'Stop tracking'}
          variant="danger"
          isPending={setTracking.isPending}
          onConfirm={() =>
            void runTracking({
              isTracked: false,
              initialQuantity: null,
              showStockToCustomers: item.showStockToCustomers,
              successMessage: 'Stock tracking stopped.',
            }).then(() => setIsConfirmingDisable(false))
          }
          onCancel={() => { if (!setTracking.isPending) setIsConfirmingDisable(false) }}
        />
      ) : null}
    </div>
  )
}

function AdjustStockDrawer({
  item,
  subjectLabel,
  onClose,
}: {
  item: InventoryItemRecord | null
  subjectLabel: string
  onClose: () => void
}) {
  const toast = useToast()
  const adjustInventory = useAdjustInventory()
  const [direction, setDirection] = useState<'add' | 'remove'>('add')
  const [quantityText, setQuantityText] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  const currentQuantity = item?.quantityOnHand ?? 0
  const preview = resultingQuantity(direction, quantityText, currentQuantity)

  const submit = async () => {
    if (!item) return
    const validationError = validateStockAdjustment({ direction, quantityText, reason, currentQuantity })
    if (validationError) {
      setError(validationError)
      return
    }
    const quantity = Number(quantityText)
    setError(null)
    try {
      await adjustInventory.mutateAsync({
        itemId: item.id,
        delta: direction === 'add' ? quantity : -quantity,
        reason: reason.trim(),
      })
      toast.success('Stock updated.')
      onClose()
    } catch (mutationError) {
      setError(getProductErrorMessage(mutationError, 'Could not adjust stock.'))
    }
  }

  return (
    <Drawer open={item !== null} title={`Adjust stock — ${subjectLabel}`} onClose={onClose} isBusy={adjustInventory.isPending}>
      {item ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Currently <span className="font-semibold text-ink">{currentQuantity} in stock</span> for {subjectLabel}.
          </p>
          {error ? <p role="alert" className={errorClasses}>{error}</p> : null}

          <fieldset>
            <legend className={labelClasses}>Adjustment type</legend>
            <div className="grid grid-cols-2 gap-2">
              <label className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold ${direction === 'add' ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line text-ink'}`}>
                <input type="radio" name="adjust-direction" className="sr-only" checked={direction === 'add'} onChange={() => setDirection('add')} />
                Add stock
              </label>
              <label className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold ${direction === 'remove' ? 'border-brand bg-brand-soft text-brand-dark' : 'border-line text-ink'}`}>
                <input type="radio" name="adjust-direction" className="sr-only" checked={direction === 'remove'} onChange={() => setDirection('remove')} />
                Remove stock
              </label>
            </div>
          </fieldset>

          <div>
            <label className={labelClasses} htmlFor="adjust-quantity">Quantity</label>
            <input
              id="adjust-quantity"
              type="number"
              min={1}
              inputMode="numeric"
              className={inputClasses}
              value={quantityText}
              onChange={(event) => setQuantityText(event.target.value)}
              placeholder="e.g. 10"
            />
          </div>

          <div>
            <label className={labelClasses} htmlFor="adjust-reason">Reason (required)</label>
            <input
              id="adjust-reason"
              type="text"
              className={inputClasses}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="e.g. Delivery received"
              maxLength={500}
            />
          </div>

          <p className="rounded-xl bg-canvas px-4 py-3 text-sm text-ink" aria-live="polite">
            {preview !== null
              ? <>Resulting stock: <span className="font-semibold">{preview}</span>{direction === 'remove' && preview === 0 ? ' (out of stock)' : ''}</>
              : 'Enter a quantity to preview the resulting stock.'}
          </p>

          <button
            type="button"
            onClick={() => void submit()}
            disabled={adjustInventory.isPending}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60"
          >
            {adjustInventory.isPending ? 'Saving…' : direction === 'add' ? 'Add stock' : 'Remove stock'}
          </button>
        </div>
      ) : null}
    </Drawer>
  )
}

export function ProductInventorySection({ product }: ProductInventorySectionProps) {
  const inventoryQuery = useProductInventory(product.id)
  const variantsQuery = useProductVariants(product.id)
  const [sectionError, setSectionError] = useState<string | null>(null)
  const [adjustingItem, setAdjustingItem] = useState<InventoryItemRecord | null>(null)
  const [variantPage, setVariantPage] = useState(0)

  const items = inventoryQuery.data ?? []
  const variants = variantsQuery.data ?? []
  const productLevelItem = items.find((item) => item.variantId === null) ?? null
  const variantItems = items.filter((item) => item.variantId !== null)
  const usesVariantTracking = variantItems.length > 0
  const canMutate = product.status !== 'deleted'

  const totalVariants = variants.length
  const totalVariantPages = Math.max(1, totalVariants)
  const currentVariant = variants[variantPage]

  return (
    <section aria-labelledby="inventory-heading">
      <h2 id="inventory-heading" className="text-lg font-semibold">Inventory</h2>
      <p className="mt-1 text-sm leading-6 text-muted">
        Count stock for the whole product or for each variant — never both for the same product.
        Untracked items are not counted and are different from tracked items at zero.
        Stock only changes when you adjust it here.
      </p>

      {sectionError ? <p role="alert" className={`${errorClasses} mt-3`}>{sectionError}</p> : null}

      {inventoryQuery.isLoading || variantsQuery.isLoading ? (
        <p className="mt-4 text-sm text-muted" role="status">Loading inventory…</p>
      ) : inventoryQuery.isError ? (
        <p role="alert" className={`${errorClasses} mt-4`}>
          {getProductErrorMessage(inventoryQuery.error, 'Could not load inventory.')}
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {!usesVariantTracking ? (
            <div className="rounded-xl border border-line bg-white">
              <InventorySubjectRow
                subjectLabel="Whole product"
                product={product}
                variantId={null}
                item={productLevelItem}
                canMutate={canMutate}
                onAdjust={setAdjustingItem}
                onError={setSectionError}
              />
            </div>
          ) : (
            <p className="rounded-xl bg-canvas px-4 py-3 text-sm text-muted">
              Stock is tracked per variant for this product, so there is no whole-product quantity.
            </p>
          )}

          {variants.length > 0 ? (
            <div>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">
                  Variants ({totalVariants} {totalVariants === 1 ? 'variant' : 'variants'})
                </h3>
                {totalVariantPages > 1 ? (
                  <p className="text-sm text-muted" role="status">
                    Page {variantPage + 1} of {totalVariantPages}
                  </p>
                ) : null}
              </div>

              {productLevelItem ? (
                <p className="mt-2 rounded-xl bg-canvas px-4 py-3 text-sm text-muted">
                  Stock is tracked for the whole product, not per variant. Stop whole-product tracking to switch to per-variant tracking.
                </p>
              ) : currentVariant ? (
                <div className="rounded-2xl border border-line p-4 sm:p-5" aria-label="Inventory variants and pagination">
                  <div className="rounded-xl border border-line bg-white">
                    <InventorySubjectRow
                      key={currentVariant.id}
                      subjectLabel={currentVariant.name}
                      product={product}
                      variantId={currentVariant.id}
                      item={variantItems.find((item) => item.variantId === currentVariant.id) ?? null}
                      canMutate={canMutate}
                      onAdjust={setAdjustingItem}
                      onError={setSectionError}
                    />
                  </div>

                  {totalVariantPages > 1 ? (
                    <CataloguePagination
                      page={variantPage}
                      totalPages={totalVariantPages}
                      onPrevious={() => setVariantPage((c) => Math.max(0, c - 1))}
                      onNext={() => setVariantPage((c) => Math.min(totalVariantPages - 1, c + 1))}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      <AdjustStockDrawer
        item={adjustingItem}
        subjectLabel={
          adjustingItem?.variantId
            ? variants.find((variant) => variant.id === adjustingItem.variantId)?.name ?? 'Variant'
            : 'Whole product'
        }
        onClose={() => setAdjustingItem(null)}
      />
    </section>
  )
}
