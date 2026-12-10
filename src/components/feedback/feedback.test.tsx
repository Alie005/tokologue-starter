import { act, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmptyState } from './EmptyState'
import { ErrorState } from './ErrorState'
import { RouteProgress } from './RouteProgress'
import { Skeleton, SkeletonCard, SkeletonRow } from './Skeleton'

describe('Skeleton', () => {
  it('renders decorative placeholders', () => {
    const { container } = render(
      <div>
        <Skeleton className="h-4 w-10" />
        <SkeletonCard />
        <SkeletonRow />
      </div>,
    )
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0)
  })
})

describe('EmptyState', () => {
  it('renders title, description and action', () => {
    render(
      <EmptyState
        title="No products yet"
        description="Create your first product to start selling."
        action={<button type="button">Add product</button>}
      />,
    )
    expect(screen.getByText('No products yet')).toBeInTheDocument()
    expect(screen.getByText('Create your first product to start selling.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add product' })).toBeInTheDocument()
  })
})

describe('ErrorState', () => {
  it('renders the mapped message with a retry action', async () => {
    const user = (await import('@testing-library/user-event')).default.setup()
    const onRetry = vi.fn()
    render(<ErrorState message="We could not load your shops." onRetry={onRetry} />)
    expect(screen.getByRole('alert')).toHaveTextContent('We could not load your shops.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

function Fetcher() {
  useQuery({
    queryKey: ['slow'],
    queryFn: () => new Promise<never>(() => {}),
    retry: false,
  })
  return null
}

describe('RouteProgress', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('appears only after a sustained fetch', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={client}>
        <Fetcher />
        <RouteProgress />
      </QueryClientProvider>,
    )
    const bar = container.firstElementChild as HTMLElement
    expect(bar.className).toContain('opacity-0')

    await act(async () => {
      vi.advanceTimersByTime(299)
    })
    expect(bar.className).toContain('opacity-0')

    await act(async () => {
      vi.advanceTimersByTime(1)
    })
    expect(bar.className).toContain('opacity-100')
    client.cancelQueries()
  })
})
