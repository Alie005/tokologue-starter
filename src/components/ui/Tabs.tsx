import { NavLink } from 'react-router-dom'

export interface TabItem {
  label: string
  href: string
  /** Match only the exact path (use for the parent/overview tab). */
  end?: boolean
}

export function Tabs({ tabs, label = 'Sections' }: { tabs: TabItem[]; label?: string }) {
  return (
    <nav aria-label={label} className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
      <div className="flex gap-1 border-b border-line">
        {tabs.map((tab) => (
          <NavLink
            key={tab.href}
            to={tab.href}
            end={tab.end}
            className={({ isActive }) =>
              `inline-flex min-h-11 shrink-0 items-center border-b-2 px-3 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                isActive
                  ? 'border-brand text-brand-dark'
                  : 'border-transparent text-muted hover:text-ink'
              }`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
