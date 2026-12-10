import { describe, expect, it } from 'vitest'
import { checklistFor, nextStepFor } from './homeNextStep'

describe('nextStepFor', () => {
  it('prompts shop creation when there are no shops', () => {
    expect(nextStepFor({ shopCount: 0, hasPublishedShop: false, productCount: 0 }).kind).toBe('create-shop')
  })

  it('prompts adding a product when a shop exists but has none', () => {
    expect(nextStepFor({ shopCount: 1, hasPublishedShop: false, productCount: 0 }).kind).toBe('add-product')
  })

  it('prompts publishing when products exist but no shop is published', () => {
    expect(nextStepFor({ shopCount: 1, hasPublishedShop: false, productCount: 3 }).kind).toBe('publish-shop')
  })

  it('prompts sharing when a shop is published', () => {
    expect(nextStepFor({ shopCount: 1, hasPublishedShop: true, productCount: 3 }).kind).toBe('share-shop')
  })
})

describe('checklistFor', () => {
  it('marks completed steps done and the next one current', () => {
    const steps = checklistFor({ shopCount: 1, hasPublishedShop: false, productCount: 2 })
    expect(steps.map((step) => step.state)).toEqual(['done', 'done', 'coming-soon', 'current'])
  })

  it('marks shop creation current for a brand-new seller', () => {
    const steps = checklistFor({ shopCount: 0, hasPublishedShop: false, productCount: 0 })
    expect(steps[0].state).toBe('current')
    expect(steps[1].state).toBe('upcoming')
  })
})
