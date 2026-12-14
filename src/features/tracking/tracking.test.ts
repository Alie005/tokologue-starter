import { describe, expect, it } from 'vitest'
import { buildTrackingUrl, getTrackingErrorMessage, trackingPath } from './tracking'

describe('tracking helpers', () => {
  it('builds tracking paths and urls without extra segments', () => {
    expect(trackingPath('abc123')).toBe('/track/abc123')
    expect(buildTrackingUrl('abc123', 'https://shop.example', '/')).toBe(
      'https://shop.example/track/abc123',
    )
    expect(buildTrackingUrl('abc123', 'https://shop.example/', '/app/')).toBe(
      'https://shop.example/app/track/abc123',
    )
  })

  it('keeps invalid-token errors generic', () => {
    expect(
      getTrackingErrorMessage(new Error("This tracking link isn't valid.")),
    ).toMatch(/isn't valid/)
    expect(getTrackingErrorMessage({ message: 'Failed to fetch' })).toMatch(/could not reach/i)
    expect(
      getTrackingErrorMessage(
        new Error('Too many issue reports were submitted recently for this order.'),
      ),
    ).toMatch(/Too many reports/)
  })
})
