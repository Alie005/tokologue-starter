export interface HomeStepInput {
  shopCount: number
  hasPublishedShop: boolean
  productCount: number
}

export interface HomeNextStep {
  title: string
  description: string
  kind: 'create-shop' | 'add-product' | 'publish-shop' | 'share-shop'
}

/** The single most useful next action for a seller, derived from real data. */
export function nextStepFor(input: HomeStepInput): HomeNextStep {
  if (input.shopCount === 0) {
    return {
      title: 'Create your first shop',
      description: 'Give your shop a name and introduce what you sell. It starts as a draft — only you can see it until you publish.',
      kind: 'create-shop',
    }
  }
  if (input.productCount === 0) {
    return {
      title: 'Add your first product',
      description: 'Build your catalogue with photos, prices and descriptions. New products start as drafts.',
      kind: 'add-product',
    }
  }
  if (!input.hasPublishedShop) {
    return {
      title: 'Publish your shop',
      description: 'Publishing makes your shop public so customers can browse your products. Your 30-day free trial starts when your first shop is published.',
      kind: 'publish-shop',
    }
  }
  return {
    title: 'Share your shop link',
    description: 'Your catalogue is ready. Share your shop link so customers can browse and contact you to buy.',
    kind: 'share-shop',
  }
}

export interface ChecklistStep {
  title: string
  description: string
  state: 'done' | 'current' | 'upcoming' | 'coming-soon'
}

export function checklistFor(input: HomeStepInput): ChecklistStep[] {
  const shopDone = input.shopCount > 0
  const productsDone = input.productCount > 0
  const shareDone = input.hasPublishedShop
  const currentIndex = !shopDone ? 0 : !productsDone ? 1 : !shareDone ? 3 : -1

  const stateFor = (index: number, done: boolean): ChecklistStep['state'] => {
    if (done) return 'done'
    return index === currentIndex ? 'current' : 'upcoming'
  }

  return [
    {
      title: 'Create your shop',
      description: 'Give your shop a name and introduce what you sell.',
      state: stateFor(0, shopDone),
    },
    {
      title: 'Add your products',
      description: 'Build your catalogue with photos, prices and descriptions.',
      state: stateFor(1, productsDone),
    },
    {
      title: 'Set up inventory',
      description: 'Stock tracking is coming soon. Until then, you manage availability yourself.',
      state: 'coming-soon',
    },
    {
      title: 'Share your catalogue',
      description: 'Publish your shop and share its link with customers.',
      state: stateFor(3, shareDone),
    },
  ]
}
