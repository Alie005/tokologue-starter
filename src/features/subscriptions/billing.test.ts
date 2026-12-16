import { describe, expect, it } from 'vitest'
import {
  bundleTierForCount,
  bundleTierLabel,
  countShopsAcceptingOrders,
  estimateMonthlyBaseMinor,
  filterShopsByName,
  nextRenewalInfo,
  paginateList,
  purchaseConfigError,
  retentionChargeMinor,
  retentionSelectionsFromRecord,
  retentionTotalMinor,
  shopMonthlyRateMinor,
  shopStatusLabel,
  unusedSlotsForCount,
  type BillingShop,
} from './billing'

function shop(overrides: Partial<BillingShop>): BillingShop {
  return {
    shopId: 'shop-1',
    shopName: 'Shop',
    slug: 'shop',
    shopStatus: 'published',
    coverageState: 'active',
    coverageSource: 'paid',
    coverageStart: '2026-01-01T00:00:00.000Z',
    coverageEnd: '2026-02-01T00:00:00.000Z',
    graceEnd: '2026-02-04T00:00:00.000Z',
    arrangement: 'individual',
    bundleId: null,
    bundleCapacity: null,
    cancelAtPeriodEnd: false,
    billingPeriodMonths: 1,
    isTrialShop: false,
    trialEndsAt: null,
    retentionStatus: null,
    retentionPeriodEnd: null,
    ...overrides,
  }
}

describe('retentionChargeMinor', () => {
  it('prices additional months at KES 50 after the free first month', () => {
    expect(retentionChargeMinor(1)).toBe(0)
    expect(retentionChargeMinor(2)).toBe(5000)
    expect(retentionChargeMinor(3)).toBe(10000)
    expect(retentionChargeMinor(4)).toBe(15000)
    expect(retentionChargeMinor(6)).toBe(25000)
    expect(retentionChargeMinor(12)).toBe(55000)
  })

  it('rejects out-of-range durations', () => {
    expect(retentionChargeMinor(0)).toBeNull()
    expect(retentionChargeMinor(13)).toBeNull()
    expect(retentionChargeMinor(2.5)).toBeNull()
  })
})

describe('bundleTierForCount', () => {
  it('rounds selections up to multiples of five', () => {
    expect(bundleTierForCount(1)).toBe(5)
    expect(bundleTierForCount(5)).toBe(5)
    expect(bundleTierForCount(6)).toBe(10)
    expect(bundleTierForCount(10)).toBe(10)
    expect(bundleTierForCount(11)).toBe(15)
    expect(bundleTierForCount(15)).toBe(15)
    expect(bundleTierForCount(16)).toBe(20)
    expect(bundleTierForCount(500)).toBe(500)
  })

  it('rejects zero and above-capacity counts', () => {
    expect(bundleTierForCount(0)).toBeNull()
    expect(bundleTierForCount(-1)).toBeNull()
    expect(bundleTierForCount(501)).toBeNull()
  })

  it('labels tiers for display', () => {
    expect(bundleTierLabel(5)).toBe('Tier 1 — 5 shops')
    expect(bundleTierLabel(10)).toBe('Tier 2 — 10 shops')
  })
})

describe('countShopsAcceptingOrders', () => {
  it('counts published and unlisted shops with trial/active/grace coverage', () => {
    const shops = [
      shop({ shopId: 'a', coverageState: 'active' }),
      shop({ shopId: 'b', coverageState: 'trial', isTrialShop: true }),
      shop({ shopId: 'c', coverageState: 'grace' }),
      shop({ shopId: 'd', coverageState: 'none' }),
      shop({ shopId: 'e', coverageState: 'expired' }),
      shop({ shopId: 'f', shopStatus: 'draft', coverageState: 'active' }),
      shop({ shopId: 'g', shopStatus: 'temporarily_closed', coverageState: 'active' }),
      shop({ shopId: 'h', shopStatus: 'suspended', coverageState: 'active' }),
      shop({ shopId: 'i', shopStatus: 'unlisted', coverageState: 'active' }),
      shop({ shopId: 'j', shopStatus: 'unlisted', coverageState: 'expired' }),
    ]
    expect(countShopsAcceptingOrders(shops)).toBe(4)
  })
})

describe('status-based pricing helpers', () => {
  it('prices unlisted shops at KES 300 and everything else at KES 250', () => {
    expect(shopMonthlyRateMinor('unlisted')).toBe(30000)
    expect(shopMonthlyRateMinor('published')).toBe(25000)
    expect(shopMonthlyRateMinor('draft')).toBe(25000)
    expect(shopMonthlyRateMinor('temporarily_closed')).toBe(25000)
  })

  it('estimates bundle monthly base with unused slots at KES 250', () => {
    const published = (id: string) => shop({ shopId: id, shopStatus: 'published' })
    const unlisted = (id: string) => shop({ shopId: id, shopStatus: 'unlisted' })
    expect(estimateMonthlyBaseMinor([published('a'), published('b'), published('c')])).toBe(125000)
    expect(
      estimateMonthlyBaseMinor([published('a'), published('b'), published('c'), unlisted('d')]),
    ).toBe(130000)
    expect(
      estimateMonthlyBaseMinor([
        published('a'),
        published('b'),
        published('c'),
        published('d'),
        published('e'),
        unlisted('f'),
      ]),
    ).toBe(255000)
    expect(estimateMonthlyBaseMinor([published('a')])).toBe(25000 + 4 * 25000)
  })

  it('computes unused slots per tier', () => {
    expect(unusedSlotsForCount(1)).toBe(4)
    expect(unusedSlotsForCount(3)).toBe(2)
    expect(unusedSlotsForCount(5)).toBe(0)
    expect(unusedSlotsForCount(6)).toBe(4)
    expect(unusedSlotsForCount(501)).toBeNull()
  })

  it('labels shop statuses for display', () => {
    expect(shopStatusLabel('published')).toBe('Published')
    expect(shopStatusLabel('unlisted')).toBe('Unlisted')
    expect(shopStatusLabel('temporarily_closed')).toBe('Temporarily closed')
    expect(shopStatusLabel('suspended')).toBe('Suspended')
  })
})

describe('shop dropdown helpers', () => {
  it('filters shops by case-insensitive name substring', () => {
    const shops = [
      shop({ shopId: 'a', shopName: 'Alpha Electronics' }),
      shop({ shopId: 'b', shopName: 'beta boutique' }),
      shop({ shopId: 'c', shopName: 'Gamma Grocery' }),
    ]
    expect(filterShopsByName(shops, 'ALPHA').map((s) => s.shopId)).toEqual(['a'])
    expect(filterShopsByName(shops, 'a').map((s) => s.shopId)).toEqual(['a', 'b', 'c'])
    expect(filterShopsByName(shops, '').map((s) => s.shopId)).toEqual(['a', 'b', 'c'])
    expect(filterShopsByName(shops, 'zzz')).toEqual([])
  })

  it('paginates five items per page and clamps the current page', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
    expect(paginateList(items, 1, 5)).toEqual({ pageItems: [1, 2, 3, 4, 5], currentPage: 1, pageCount: 3 })
    expect(paginateList(items, 3, 5)).toEqual({ pageItems: [11], currentPage: 3, pageCount: 3 })
    expect(paginateList(items, 9, 5).currentPage).toBe(3)
    expect(paginateList([], 1, 5)).toEqual({ pageItems: [], currentPage: 1, pageCount: 1 })
  })
})

describe('nextRenewalInfo', () => {
  const now = new Date('2026-01-10T00:00:00.000Z')

  it('returns days to the earliest future coverage end across individual and bundle shops', () => {
    const shops = [
      shop({ shopId: 'a', coverageEnd: '2026-02-09T00:00:00.000Z' }),
      shop({ shopId: 'b', coverageEnd: '2026-01-20T00:00:00.000Z', arrangement: 'bundle', bundleId: 'bundle-1' }),
      shop({ shopId: 'c', coverageEnd: '2026-01-20T00:00:00.000Z', arrangement: 'bundle', bundleId: 'bundle-1' }),
      shop({ shopId: 'd', coverageEnd: null, coverageState: 'trial' }),
    ]
    const info = nextRenewalInfo(shops, now)
    expect(info?.days).toBe(10)
  })

  it('returns null when there is no upcoming renewal', () => {
    expect(nextRenewalInfo([], now)).toBeNull()
    expect(
      nextRenewalInfo([shop({ coverageEnd: '2026-01-01T00:00:00.000Z', coverageState: 'expired' })], now),
    ).toBeNull()
    expect(nextRenewalInfo([shop({ coverageEnd: null, coverageState: 'trial' })], now)).toBeNull()
  })
})

describe('purchaseConfigError', () => {
  const bundleShopIds = ['s1', 's2', 's3', 's4', 's5']

  it('requires exactly one shop for an individual purchase', () => {
    expect(purchaseConfigError({ mode: 'purchase', arrangement: 'individual', shopIds: [], bundleId: null, months: 1 })).toMatch(/at least one/)
    expect(purchaseConfigError({ mode: 'purchase', arrangement: 'individual', shopIds: ['a', 'b'], bundleId: null, months: 1 })).toMatch(/exactly one/)
    expect(purchaseConfigError({ mode: 'purchase', arrangement: 'individual', shopIds: ['a'], bundleId: null, months: 1 })).toBeNull()
  })

  it('allows partial bundle tiers (unused slots are charged, not blocked)', () => {
    expect(purchaseConfigError({ mode: 'purchase', arrangement: 'bundle', shopIds: ['a', 'b', 'c'], bundleId: null, months: 1 })).toBeNull()
    expect(purchaseConfigError({ mode: 'purchase', arrangement: 'bundle', shopIds: bundleShopIds, bundleId: null, months: 6 })).toBeNull()
    expect(purchaseConfigError({ mode: 'purchase', arrangement: 'bundle', shopIds: [], bundleId: null, months: 1 })).toMatch(/at least one/)
  })

  it('requires exact bundle members for a bundle renewal', () => {
    const base = { mode: 'renewal' as const, arrangement: 'bundle' as const, bundleId: 'b1', months: 1, bundleMemberShopIds: bundleShopIds }
    expect(purchaseConfigError({ ...base, shopIds: bundleShopIds })).toBeNull()
    expect(purchaseConfigError({ ...base, shopIds: bundleShopIds.slice(0, 4) })).toMatch(/exactly/)
    expect(purchaseConfigError({ ...base, shopIds: [...bundleShopIds.slice(0, 4), 'other'] })).toMatch(/exactly/)
  })

  it('caps bundle upgrades at 500 total shops', () => {
    expect(
      purchaseConfigError({ mode: 'upgrade', arrangement: 'bundle', shopIds: ['x'], bundleId: 'b1', months: 1, bundleMemberCount: 500 }),
    ).toMatch(/500/)
    expect(
      purchaseConfigError({ mode: 'upgrade', arrangement: 'bundle', shopIds: ['x'], bundleId: 'b1', months: 1, bundleMemberCount: 499 }),
    ).toBeNull()
  })
})

describe('retention selections equivalence', () => {
  it('produces order-independent selections and totals', () => {
    const a = retentionSelectionsFromRecord({ 'shop-b': 6, 'shop-a': 2 })
    const b = retentionSelectionsFromRecord({ 'shop-a': 2, 'shop-b': 6 })
    expect(a).toEqual(b)
    expect(a).toEqual([
      { shopId: 'shop-a', months: 2 },
      { shopId: 'shop-b', months: 6 },
    ])
    expect(retentionTotalMinor(a)).toBe(5000 + 25000)
    expect(retentionTotalMinor([])).toBe(0)
  })

  it('supports different durations per shop', () => {
    const selections = retentionSelectionsFromRecord({ one: 1, two: 2, six: 6 })
    expect(retentionTotalMinor(selections)).toBe(0 + 5000 + 25000)
  })
})
