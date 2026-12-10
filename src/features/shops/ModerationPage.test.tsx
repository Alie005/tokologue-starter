import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/auth-context'
import { ModerationPage } from './ModerationPage'

const { shopsState, moderateState, useModerationShopsMock } = vi.hoisted(() => ({
  shopsState: {
    data: [] as Array<{
      id: string
      name: string
      slug: string
      status: 'draft' | 'published' | 'unlisted' | 'temporarily_closed' | 'suspended' | 'deleted'
      published_at: string | null
      created_at: string
      deleted_at: string | null
    }>,
    isLoading: false,
    isError: false,
    isSuccess: true,
    error: new Error('Could not load shops.'),
  },
  moderateState: {
    mutateAsync: vi.fn(),
    isPending: false,
  },
  useModerationShopsMock: vi.fn(),
}))

vi.mock('./useShops', () => ({
  useModerationShops: (enabled: boolean) => useModerationShopsMock(enabled),
  useModerateShop: () => moderateState,
}))

const moderator = {
  id: 'moderator-1',
  aud: 'authenticated',
  created_at: '2026-12-01T10:00:00Z',
  app_metadata: { platform_role: 'platform_moderator' },
  user_metadata: {},
} as AuthContextValue['user']

function renderPage(user = moderator) {
  const authValue: AuthContextValue = {
    session: null,
    user,
    status: 'signed-in',
    isLoading: false,
    error: null,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
  }
  return render(
    <MemoryRouter>
      <AuthContext.Provider value={authValue}>
        <ModerationPage />
      </AuthContext.Provider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  shopsState.data = [{
    id: 'shop-1',
    name: 'Corner Shop',
    slug: 'corner-shop',
    status: 'published',
    published_at: '2026-12-09T10:00:00Z',
    created_at: '2026-12-01T10:00:00Z',
    deleted_at: null,
  }]
  shopsState.isLoading = false
  shopsState.isError = false
  shopsState.isSuccess = true
  moderateState.mutateAsync.mockReset()
  moderateState.isPending = false
  useModerationShopsMock.mockReset()
  useModerationShopsMock.mockImplementation(() => shopsState)
})

describe('ModerationPage', () => {
  it('does not expose moderation controls to non-moderators', () => {
    renderPage({ id: 'seller-1', app_metadata: {} } as AuthContextValue['user'])

    expect(screen.getByRole('alert')).toHaveTextContent('Platform moderator access is required.')
    expect(screen.queryByRole('button', { name: 'Suspend shop' })).not.toBeInTheDocument()
    expect(useModerationShopsMock).toHaveBeenCalledWith(false)
  })

  it('requires confirmation before suspending and reports success', async () => {
    const user = userEvent.setup()
    moderateState.mutateAsync.mockResolvedValueOnce(undefined)
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Suspend shop' }))
    expect(screen.getByRole('dialog', { name: /Suspend Corner Shop/ })).toHaveTextContent(
      'Suspend Corner Shop?',
    )
    await user.type(screen.getByLabelText('Moderation reason (optional)'), 'Policy review')
    await user.click(screen.getByRole('button', { name: 'Confirm suspension' }))

    expect(moderateState.mutateAsync).toHaveBeenCalledWith({
      shopId: 'shop-1',
      action: 'suspend',
      reason: 'Policy review',
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Shop suspended.')
  })

  it('restores a suspended shop only after confirmation', async () => {
    const user = userEvent.setup()
    shopsState.data = [{ ...shopsState.data[0], status: 'suspended' }]
    moderateState.mutateAsync.mockResolvedValueOnce(undefined)
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Restore prior status' }))
    expect(screen.getByRole('dialog', { name: /Restore Corner Shop/ })).toHaveTextContent(
      'Restore Corner Shop?',
    )
    await user.click(screen.getByRole('button', { name: 'Confirm restoration' }))

    expect(moderateState.mutateAsync).toHaveBeenCalledWith({
      shopId: 'shop-1',
      action: 'restore',
      reason: undefined,
    })
  })

  it('surfaces moderation failures without reporting success', async () => {
    const user = userEvent.setup()
    moderateState.mutateAsync.mockRejectedValueOnce(new Error('Moderator authorization failed.'))
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Suspend shop' }))
    await user.click(screen.getByRole('button', { name: 'Confirm suspension' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Moderator authorization failed.')
    expect(screen.queryByText('Shop suspended.')).not.toBeInTheDocument()
  })
})
