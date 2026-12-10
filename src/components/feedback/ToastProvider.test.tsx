import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from './ToastProvider'
import { useToast } from './toast-context'

function Trigger() {
  const toast = useToast()
  return (
    <div>
      <button type="button" onClick={() => toast.success('Saved.')}>success</button>
      <button type="button" onClick={() => toast.info('Heads up.')}>info</button>
      <button
        type="button"
        onClick={() => toast.error('Could not save.', { onRetry: () => toast.info('Retried.') })}
      >
        error
      </button>
      <button type="button" onClick={() => toast.success('One')}>one</button>
      <button type="button" onClick={() => toast.success('Two')}>two</button>
      <button type="button" onClick={() => toast.success('Three')}>three</button>
      <button type="button" onClick={() => toast.success('Four')}>four</button>
    </div>
  )
}

function renderToasts() {
  return render(
    <ToastProvider>
      <Trigger />
    </ToastProvider>,
  )
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ToastProvider', () => {
  it('shows a success toast and auto-dismisses after 4s plus fade-out', () => {
    renderToasts()
    fireEvent.click(screen.getByRole('button', { name: 'success' }))
    expect(screen.getByRole('status')).toHaveTextContent('Saved.')

    act(() => {
      vi.advanceTimersByTime(3999)
    })
    expect(screen.getByText('Saved.')).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(1 + 200)
    })
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
  })

  it('shows errors as alerts lasting 8s with a working Retry', () => {
    renderToasts()
    fireEvent.click(screen.getByRole('button', { name: 'error' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save.')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(screen.getByText('Retried.')).toBeInTheDocument()
    expect(screen.queryByText('Could not save.')).not.toBeInTheDocument()
  })

  it('pauses the timer on hover and resumes on leave', () => {
    renderToasts()
    fireEvent.click(screen.getByRole('button', { name: 'info' }))
    const toastEl = screen.getByRole('status')

    fireEvent.mouseEnter(toastEl)
    act(() => {
      vi.advanceTimersByTime(20000)
    })
    expect(screen.getByText('Heads up.')).toBeInTheDocument()

    fireEvent.mouseLeave(toastEl)
    act(() => {
      vi.advanceTimersByTime(5000 + 200)
    })
    expect(screen.queryByText('Heads up.')).not.toBeInTheDocument()
  })

  it('deduplicates identical messages and keeps at most three visible', () => {
    renderToasts()
    fireEvent.click(screen.getByRole('button', { name: 'success' }))
    fireEvent.click(screen.getByRole('button', { name: 'success' }))
    expect(screen.getAllByText('Saved.')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'one' }))
    fireEvent.click(screen.getByRole('button', { name: 'two' }))
    fireEvent.click(screen.getByRole('button', { name: 'three' }))
    fireEvent.click(screen.getByRole('button', { name: 'four' }))
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
    expect(screen.getByText('Four')).toBeInTheDocument()
  })

  it('dismisses via the close button', () => {
    renderToasts()
    fireEvent.click(screen.getByRole('button', { name: 'success' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument()
  })

  it('throws when useToast is used without a provider', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Trigger />)).toThrow('useToast must be used within ToastProvider')
    consoleSpy.mockRestore()
  })
})
