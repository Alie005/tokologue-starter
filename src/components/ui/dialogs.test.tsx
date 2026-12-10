import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'
import { Drawer } from './Drawer'

describe('ConfirmDialog', () => {
  it('opens as a modal dialog, confirms, and cancels', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const { rerender } = render(
      <ConfirmDialog
        open={false}
        title="Suspend Corner Shop?"
        description="Suspension hides this shop publicly."
        confirmLabel="Suspend shop"
        variant="danger"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )
    rerender(
      <ConfirmDialog
        open
        title="Suspend Corner Shop?"
        description="Suspension hides this shop publicly."
        confirmLabel="Suspend shop"
        variant="danger"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: /Suspend Corner Shop/ })
    expect(dialog).toHaveProperty('open', true)
    expect(screen.getByText('Suspension hides this shop publicly.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Suspend shop' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('closes on Escape through the native cancel event and stays open on error', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    render(
      <ConfirmDialog
        open
        title="Delete product?"
        confirmLabel="Delete"
        error="Could not delete this product."
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Could not delete this product.')
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)

    const dialog = screen.getByRole('dialog', { name: /Delete product/ })
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('disables actions while pending', () => {
    render(
      <ConfirmDialog
        open
        title="Publish shop?"
        confirmLabel="Publish shop"
        isPending
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: 'Please wait…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  })
})

describe('Drawer', () => {
  it('renders content in a labelled dialog with a close button', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(
      <Drawer open title="Create shop" onClose={onClose}>
        <p>Form body</p>
      </Drawer>,
    )
    expect(screen.getByRole('dialog', { name: 'Create shop' })).toHaveProperty('open', true)
    expect(screen.getByText('Form body')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
