import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from './App'

describe('App', () => {
  it('renders the seller workspace overview', () => {
    render(<App />)

    expect(screen.getByText('Good things start here.')).toBeInTheDocument()
    expect(screen.getByText('Workspace overview')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /tokologue/i })).toHaveAttribute(
      'href',
      import.meta.env.BASE_URL,
    )
  })
})