import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SelectedShopCard } from './HomePage'

const switcherMocks = vi.hoisted(() => ({
  storeShopId: vi.fn(),
  shopSectionPath: vi.fn(),
}))

vi.mock('./useCurrentShop', () => ({
  useCurrentShop: () => ({
    shopId: 'shop-1',
    shop: { id: 'shop-1', name: 'Corner Shop' },
    shops: [
      { id: 'shop-1', name: 'Corner Shop' },
      { id: 'shop-2', name: 'Market' },
    ],
  }),
  storeShopId: switcherMocks.storeShopId,
  shopSectionPath: switcherMocks.shopSectionPath,
}))

function CurrentPath() {
  const { pathname } = useLocation()
  return <p>{pathname}</p>
}

describe('SelectedShopCard', () => {
  beforeEach(() => {
    switcherMocks.storeShopId.mockReset()
    switcherMocks.shopSectionPath.mockReset()
    switcherMocks.shopSectionPath.mockImplementation(
      (_pathname: string, shopId: string) => `/workspace/shops/${shopId}`,
    )
  })

  it('switches to the selected shop through the existing shop switcher', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/workspace']}>
        <SelectedShopCard
          shop={{ id: 'shop-1', name: 'Corner Shop', description: null, status: 'published' }}
          pendingOrderCount={0}
          trialStatus="active"
          shops={[
            { id: 'shop-1', name: 'Corner Shop' },
            { id: 'shop-2', name: 'Market' },
          ]}
          onCreateShop={vi.fn()}
        />
        <CurrentPath />
      </MemoryRouter>,
    )

    await user.selectOptions(screen.getByRole('combobox', { name: 'Current shop' }), 'shop-2')

    expect(switcherMocks.storeShopId).toHaveBeenCalledWith('shop-2')
    expect(switcherMocks.shopSectionPath).toHaveBeenCalledWith('/workspace', 'shop-2')
    expect(screen.getByText('/workspace/shops/shop-2')).toBeInTheDocument()
  })
})
