import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/feedback/ToastProvider'
import type { ShopRecord } from './useShops'
import { ShopVisibilityTab } from './ShopVisibilityTab'

const { shopState, publishState, lifecycleState, deletionState } = vi.hoisted(() => ({
  shopState: { current: null as ShopRecord | null },
  publishState: { mutateAsync: vi.fn(), isPending: false },
  lifecycleState: { mutateAsync: vi.fn(), isPending: false },
  deletionState: { mutateAsync: vi.fn(), isPending: false },
}))

vi.mock('./useShops', () => ({
  useShop: () => ({ data: shopState.current, isLoading: false, isError: false, refetch: vi.fn() }),
  usePublishShop: () => publishState,
  useUpdateShopStatus: () => lifecycleState,
  useDeleteShop: () => deletionState,
}))

const cornerShop: ShopRecord = { id: 'shop-1', sellerAccountId: 'account-1', name: 'Corner Shop', slug: 'corner-shop', status: 'published', description: 'A neighborhood shop' }
const marketShop: ShopRecord = { id: 'shop-2', sellerAccountId: 'account-1', name: 'Market', slug: 'market', status: 'draft', description: null }

function renderTab() {
  return render(
    <MemoryRouter initialEntries={[`/workspace/shops/${shopState.current?.id}/visibility`]}>
      <ToastProvider>
        <Routes>
          <Route path="/workspace/shops/:shopId/visibility" element={<ShopVisibilityTab />} />
          <Route path="/workspace/shops" element={<p>shops list</p>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  shopState.current = cornerShop
  publishState.mutateAsync.mockReset()
  publishState.isPending = false
  lifecycleState.mutateAsync.mockReset()
  lifecycleState.isPending = false
  deletionState.mutateAsync.mockReset()
  deletionState.isPending = false
})

describe('ShopVisibilityTab', () => {
  it('requires confirmation and reports successful publication of a Draft shop', async () => {
    const user = userEvent.setup()
    shopState.current = marketShop
    publishState.mutateAsync.mockResolvedValueOnce({ ...marketShop, status: 'published' })
    renderTab()

    await user.click(screen.getByRole('button', { name: 'Publish shop' }))

    const dialog = screen.getByRole('dialog', { name: /Publish Market/ })
    expect(dialog).toHaveTextContent(
      'Publishing makes this shop publicly accessible.',
    )
    await user.click(within(dialog).getByRole('button', { name: 'Publish shop' }))

    expect(publishState.mutateAsync).toHaveBeenCalledWith({ shopId: 'shop-2' })
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Market is now published and publicly accessible.',
    )
  })

  it('prevents duplicate publication submissions while one is in progress', async () => {
    const user = userEvent.setup()
    shopState.current = marketShop
    let resolvePublication!: (shop: ShopRecord) => void
    publishState.mutateAsync.mockImplementation(
      () => new Promise<ShopRecord>((resolve) => { resolvePublication = resolve }),
    )
    renderTab()

    await user.click(screen.getByRole('button', { name: 'Publish shop' }))
    await user.click(within(screen.getByRole('dialog', { name: /Publish Market/ })).getByRole('button', { name: 'Publish shop' }))

    expect(screen.getByRole('button', { name: 'Please wait…' })).toBeDisabled()
    expect(publishState.mutateAsync).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Please wait…' }))
    expect(publishState.mutateAsync).toHaveBeenCalledTimes(1)

    resolvePublication({ ...marketShop, status: 'published' })
    expect(await screen.findByRole('status')).toHaveTextContent('Market is now published')
  })

  it('shows publication failures in the dialog and does not report success', async () => {
    const user = userEvent.setup()
    shopState.current = marketShop
    publishState.mutateAsync.mockRejectedValueOnce({
      code: '42501',
      message: 'row-level security policy violation',
    })
    renderTab()

    await user.click(screen.getByRole('button', { name: 'Publish shop' }))
    await user.click(within(screen.getByRole('dialog', { name: /Publish Market/ })).getByRole('button', { name: 'Publish shop' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You do not have permission to publish this shop.',
    )
    expect(screen.queryByText(/is now published/)).not.toBeInTheDocument()
  })

  it('confirms and applies unlisting while preserving the shop identity', async () => {
    const user = userEvent.setup()
    lifecycleState.mutateAsync.mockResolvedValueOnce({ ...cornerShop, status: 'unlisted' })
    renderTab()

    await user.click(screen.getByRole('radio', { name: /Unlist shop/ }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('dialog', { name: /Unlisted Corner Shop/ })).toHaveTextContent(
      'Its URL and first publication date will be preserved.',
    )
    await user.click(screen.getByRole('button', { name: 'Confirm status change' }))

    expect(lifecycleState.mutateAsync).toHaveBeenCalledWith({
      shopId: 'shop-1',
      status: 'unlisted',
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Corner Shop is now Unlisted.')
  })

  it('routes seller deletion through the confirmed soft-delete workflow', async () => {
    const user = userEvent.setup()
    deletionState.mutateAsync.mockResolvedValueOnce(undefined)
    renderTab()

    await user.click(screen.getByRole('button', { name: 'Delete shop' }))
    const dialog = screen.getByRole('dialog', { name: /Delete Corner Shop/ })
    expect(dialog).toHaveTextContent('database record will be retained for audit')
    await user.click(within(dialog).getByRole('button', { name: 'Delete shop' }))

    expect(deletionState.mutateAsync).toHaveBeenCalledWith({ shopId: 'shop-1' })
    expect(await screen.findByText('shops list')).toBeInTheDocument()
  })
})
