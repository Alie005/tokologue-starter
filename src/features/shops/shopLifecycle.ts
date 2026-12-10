import type { ShopStatus } from './useShops'

export interface LifecycleAction {
  status: ShopStatus
  label: string
}

/** Allowed seller lifecycle transitions (suspended/deleted are handled elsewhere). */
export const lifecycleActions: Partial<Record<ShopStatus, LifecycleAction[]>> = {
  published: [
    { status: 'unlisted', label: 'Unlist shop' },
    { status: 'temporarily_closed', label: 'Temporarily close shop' },
  ],
  unlisted: [
    { status: 'draft', label: 'Return to Draft' },
    { status: 'published', label: 'Publish shop' },
    { status: 'temporarily_closed', label: 'Temporarily close shop' },
  ],
  temporarily_closed: [
    { status: 'published', label: 'Reopen shop' },
    { status: 'unlisted', label: 'Make Unlisted' },
  ],
}

export function lifecycleActionsFor(status: ShopStatus): LifecycleAction[] {
  return lifecycleActions[status] ?? []
}
