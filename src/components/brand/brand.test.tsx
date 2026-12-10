import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BrandLoader } from './BrandLoader'
import { TokologueMark } from './TokologueMark'

describe('TokologueMark', () => {
  it('renders the decorative t mark', () => {
    const { container } = render(<TokologueMark />)
    expect(container.textContent).toBe('t')
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
  })
})

describe('BrandLoader', () => {
  it('uses the boot-splash classes so splash and loader look identical', () => {
    const { container } = render(<BrandLoader />)
    expect(screen.getByRole('status', { name: 'Loading Tokologue' })).toBeInTheDocument()
    expect(container.querySelector('.tk-boot')).not.toBeNull()
    expect(container.querySelector('.tk-mark')).not.toBeNull()
    expect(screen.getByText('Loading Tokologue…')).toBeInTheDocument()
  })
})
