import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { GettingStartedProgression } from './HomePage'

describe('GettingStartedProgression', () => {
  it('renders getting started steps', () => {
    render(
      <MemoryRouter>
        <GettingStartedProgression shopCount={1} hasPublishedShop={true} productCount={3} currentShopId="shop-1" />
      </MemoryRouter>,
    )

    expect(screen.getByText('Getting started')).toBeInTheDocument()
    expect(screen.getByText('1. Create your seller account')).toBeInTheDocument()
    expect(screen.getByText('7. Fulfil your first order')).toBeInTheDocument()
  })
})
