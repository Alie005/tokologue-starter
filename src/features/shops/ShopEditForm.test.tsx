import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShopRecord } from './useShops'
import { ShopEditForm } from './ShopEditForm'

const { mutateAsync, queryState, mutationState } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  queryState: {
    data: null as ShopRecord | null,
    error: null as Error | null,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  },
  mutationState: { isPending: false },
}))
vi.mock('./useShops', () => ({
  useShop: () => queryState,
  useUpdateShop: () => ({ mutateAsync, isPending: mutationState.isPending }),
}))

const existingShop: ShopRecord = {
  id: 'shop-1',
  sellerAccountId: 'account-1',
  name: 'Corner Shop',
  slug: 'corner-shop',
  status: 'draft',
  description: 'A neighborhood shop',
  fulfillmentMethods: { delivery: true, collection: false },
}

beforeEach(() => {
  mutateAsync.mockReset()
  queryState.data = existingShop
  queryState.error = null
  queryState.isLoading = false
  queryState.isError = false
  queryState.isFetching = false
  queryState.refetch.mockReset()
  mutationState.isPending = false
})

describe('ShopEditForm', () => {
  it('loads the existing shop name and description', async () => {
    render(<ShopEditForm shopId="shop-1" onClose={vi.fn()} onSaved={vi.fn()} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Shop name')).toHaveValue('Corner Shop')
      expect(screen.getByLabelText(/Description/)).toHaveValue('A neighborhood shop')
    })
    expect(screen.getByRole('note')).toHaveTextContent(
      'Draft — only authorized sellers can access this shop.',
    )
    expect(screen.getByRole('note')).toHaveTextContent('It will not appear publicly until it is published.')
    expect(screen.getByText('First published:')).toHaveTextContent('Not published')
  })

  it('saves a name edit and passes the database-returned record to the caller', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    const updatedShop: ShopRecord = {
      ...existingShop,
      name: 'Corner Market',
      description: 'A neighborhood shop',
    }
    mutateAsync.mockResolvedValueOnce(updatedShop)
    render(<ShopEditForm shopId="shop-1" onClose={vi.fn()} onSaved={onSaved} />)

    const nameInput = screen.getByLabelText('Shop name')
    await user.clear(nameInput)
    await user.type(nameInput, '  Corner Market  ')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(mutateAsync).toHaveBeenCalledWith({
      shopId: 'shop-1',
      name: 'Corner Market',
      description: 'A neighborhood shop',
      socialLinks: {},
      fulfillmentMethods: { delivery: true, collection: false },
    })
    expect(onSaved).toHaveBeenCalledWith(updatedShop)
  })

  it('allows the description to be cleared', async () => {
    const user = userEvent.setup()
    mutateAsync.mockResolvedValueOnce({ ...existingShop, description: null })
    render(<ShopEditForm shopId="shop-1" onClose={vi.fn()} onSaved={vi.fn()} />)

    await user.clear(screen.getByLabelText(/Description/))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(mutateAsync).toHaveBeenCalledWith({
      shopId: 'shop-1',
      name: 'Corner Shop',
      description: null,
      socialLinks: {},
      fulfillmentMethods: { delivery: true, collection: false },
    })
  })

  it('edits supported social links and removes cleared values', async () => {
    const user = userEvent.setup()
    queryState.data = {
      ...existingShop,
      socialLinks: { instagram: 'https://instagram.com/old-shop', whatsapp: '254712345678' },
    }
    mutateAsync.mockResolvedValueOnce(existingShop)
    render(<ShopEditForm shopId="shop-1" onClose={vi.fn()} onSaved={vi.fn()} />)

    await user.clear(screen.getByLabelText('Instagram'))
    await user.type(screen.getByLabelText('Instagram'), 'instagram.com/new-shop')
    await user.clear(screen.getByLabelText('WhatsApp'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(mutateAsync).toHaveBeenCalledWith({
      shopId: 'shop-1',
      name: 'Corner Shop',
      description: 'A neighborhood shop',
      socialLinks: { instagram: 'instagram.com/new-shop', whatsapp: '' },
      fulfillmentMethods: { delivery: true, collection: false },
    })
  })

  it('requires at least one fulfillment option before saving', async () => {
    const user = userEvent.setup()
    render(<ShopEditForm shopId="shop-1" onClose={vi.fn()} onSaved={vi.fn()} />)

    await user.click(screen.getByRole('checkbox', { name: /Delivery/ }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Select at least one fulfillment option (delivery or collection).',
    )
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('validates a blank shop name before saving', async () => {
    const user = userEvent.setup()
    render(<ShopEditForm shopId="shop-1" onClose={vi.fn()} onSaved={vi.fn()} />)

    await user.clear(screen.getByLabelText('Shop name'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a name for your shop.')
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('prevents another save while an update is pending', () => {
    mutationState.isPending = true
    render(<ShopEditForm shopId="shop-1" onClose={vi.fn()} onSaved={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Saving changes…' })).toBeDisabled()
    expect(screen.getByLabelText('Shop name')).toBeDisabled()
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('shows an RLS permission error from the database', async () => {
    const user = userEvent.setup()
    mutateAsync.mockRejectedValueOnce({
      code: '42501',
      message: 'row-level security policy violation',
    })
    render(<ShopEditForm shopId="shop-1" onClose={vi.fn()} onSaved={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You do not have permission to edit this shop.',
    )
  })

  it('shows a loading state while the shop is being fetched', () => {
    queryState.isLoading = true
    queryState.data = null
    render(<ShopEditForm shopId="shop-1" onClose={vi.fn()} onSaved={vi.fn()} />)

    expect(screen.getByRole('status')).toHaveTextContent('Loading shop details')
  })
})
