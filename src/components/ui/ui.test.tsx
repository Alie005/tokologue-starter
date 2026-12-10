import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { Breadcrumbs } from './Breadcrumbs'
import { Button } from './Button'
import { FormField } from './FormField'
import { fieldDescribedBy } from './fieldDescribedBy'
import { PageHeader } from './PageHeader'
import { StatusBadge } from './StatusBadge'
import { Tabs } from './Tabs'
import { inputClasses } from '../../features/auth/styles'

describe('Button', () => {
  it('is a real button with type button by default and fires clicks', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Save</Button>)
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toHaveAttribute('type', 'button')
    await user.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('shows pending state, disables, and ignores clicks', () => {
    const onClick = vi.fn()
    render(
      <Button isPending pendingLabel="Saving…" onClick={onClick}>
        Save
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Saving…' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('explains why a disabled button cannot be used', () => {
    render(
      <Button disabled disabledReason="Publish your shop first">
        Publish product
      </Button>,
    )
    expect(screen.getByRole('button', { name: 'Publish product' })).toBeDisabled()
    expect(screen.getByText('Publish your shop first')).toBeInTheDocument()
  })

  it('supports submit type for forms', () => {
    render(<Button type="submit">Find shop</Button>)
    expect(screen.getByRole('button', { name: 'Find shop' })).toHaveAttribute('type', 'submit')
  })
})

describe('shared input classes', () => {
  it('uses 16px text on phones to prevent iOS focus zoom', () => {
    expect(inputClasses).toContain('text-base')
    expect(inputClasses).toContain('sm:text-sm')
    expect(inputClasses).toContain('min-h-11')
  })
})

describe('FormField', () => {
  it('associates label, hint and error with the control', () => {
    render(
      <FormField id="shop-name" label="Shop name" hint="Shown to customers.">
        <input id="shop-name" aria-describedby={fieldDescribedBy('shop-name', 'Shown to customers.', null)} />
      </FormField>,
    )
    expect(screen.getByLabelText('Shop name')).toBeInTheDocument()
    expect(screen.getByText('Shown to customers.')).toHaveAttribute('id', 'shop-name-hint')
    expect(fieldDescribedBy('shop-name', 'Hint', 'Error')).toBe('shop-name-hint shop-name-error')
  })

  it('shows errors instead of hints and marks optional fields', () => {
    render(
      <FormField id="desc" label="Description" optional hint="Hint text" error="Description is too long.">
        <input id="desc" />
      </FormField>,
    )
    expect(screen.getByLabelText(/Description \(optional\)/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Description is too long.')
    expect(screen.queryByText('Hint text')).not.toBeInTheDocument()
  })
})

describe('StatusBadge', () => {
  it('renders plain-language shop and product status labels', () => {
    const { rerender } = render(<StatusBadge kind="shop" status="temporarily_closed" />)
    expect(screen.getByText('Temporarily closed')).toBeInTheDocument()

    rerender(<StatusBadge kind="product" status="archived" />)
    expect(screen.getByText('Archived')).toBeInTheDocument()
  })
})

describe('PageHeader', () => {
  it('renders the single h1 with description and actions', () => {
    render(
      <PageHeader
        title="Products"
        description="Manage this shop’s catalogue."
        actions={<button type="button">Add product</button>}
      />,
    )
    expect(screen.getByRole('heading', { name: 'Products' })).toBeInTheDocument()
    expect(screen.getByText('Manage this shop’s catalogue.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add product' })).toBeInTheDocument()
  })
})

describe('Breadcrumbs', () => {
  it('renders linked ancestors, current page, and a phone back link', () => {
    render(
      <MemoryRouter>
        <Breadcrumbs
          items={[
            { label: 'Home', href: '/workspace' },
            { label: 'Products', href: '/workspace/products' },
            { label: 'Canvas Tote' },
          ]}
        />
      </MemoryRouter>,
    )
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Products' }).length).toBeGreaterThan(0)
    expect(screen.getByText('Canvas Tote')).toHaveAttribute('aria-current', 'page')
  })
})

describe('Tabs', () => {
  it('marks the current tab with aria-current via NavLink', () => {
    render(
      <MemoryRouter initialEntries={['/workspace/shops/s1/products']}>
        <Tabs
          tabs={[
            { label: 'Overview', href: '/workspace/shops/s1', end: true },
            { label: 'Products', href: '/workspace/shops/s1/products' },
          ]}
        />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Products' })).toHaveAttribute('aria-current', 'page')
  })
})
