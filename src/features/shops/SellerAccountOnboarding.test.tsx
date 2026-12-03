import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SellerAccountOnboarding } from './SellerAccountOnboarding'

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }))
vi.mock('./useSellerAccounts', () => ({
  useCreateSellerAccount: () => ({ mutate, isPending: false }),
  useSellerAccounts: () => ({}),
}))

describe('SellerAccountOnboarding', () => {
  it('creates an account with the entered name', async () => {
    const user = userEvent.setup()
    render(<SellerAccountOnboarding />)

    await user.type(screen.getByLabelText('Business name'), 'My Shop')
    await user.click(screen.getByRole('button', { name: 'Create seller account' }))

    expect(mutate).toHaveBeenCalledWith('My Shop', expect.any(Object))
  })

  it('validates an empty name', async () => {
    const user = userEvent.setup()
    render(<SellerAccountOnboarding />)

    await user.click(screen.getByRole('button', { name: 'Create seller account' }))

    expect(await screen.findByText('Enter a name for your seller account.')).toBeInTheDocument()
    expect(mutate).not.toHaveBeenCalled()
  })

  it('shows a friendly message on duplicate (23505)', async () => {
    const user = userEvent.setup()
    mutate.mockImplementationOnce((_name, options) => options.onError({ code: '23505' }))
    render(<SellerAccountOnboarding />)

    await user.type(screen.getByLabelText('Business name'), 'My Shop')
    await user.click(screen.getByRole('button', { name: 'Create seller account' }))

    expect(await screen.findByText('You already have a seller account.')).toBeInTheDocument()
  })
})