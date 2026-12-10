import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { NotFoundPage } from './NotFoundPage'

describe('NotFoundPage', () => {
  it('renders a friendly message and one link home', () => {
    render(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    const homeLink = screen.getByRole('link', { name: 'Go to Tokologue home' })
    expect(homeLink).toHaveAttribute('href', '/')
    expect(screen.getAllByRole('link')).toHaveLength(1)
  })
})
