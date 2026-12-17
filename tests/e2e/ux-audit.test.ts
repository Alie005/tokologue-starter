import { test } from '@playwright/test'

const VIEWPORTS = [
  { name: 'mobile-320', width: 320, height: 640 },
  { name: 'mobile-360', width: 360, height: 640 },
  { name: 'mobile-375', width: 375, height: 640 },
  { name: 'mobile-390', width: 390, height: 640 },
  { name: 'mobile-430', width: 430, height: 640 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
]

const ROUTES = [
  { path: '/', label: 'root-redirect' },
  { path: '/discover', label: 'discover' },
  { path: '/workspace', label: 'workspace-home' },
  { path: '/workspace/shops', label: 'shops-page' },
  { path: '/workspace/billing', label: 'billing-page' },
  { path: '/workspace/sales', label: 'sales-page' },
  { path: '/workspace/notifications', label: 'notifications-page' },
  { path: '/auth', label: 'auth-page' },
]

test.describe('UX Audit - Screenshots across viewports', () => {
  for (const viewport of VIEWPORTS) {
    test.describe(`${viewport.name} (${viewport.width}x${viewport.height})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height })
      })

      for (const route of ROUTES) {
        test(`captures ${route.label}`, async ({ page }) => {
          const response = await page.goto(route.path, { waitUntil: 'networkidle', timeout: 30000 })
          if (response) {
            console.log(`${viewport.name} ${route.label}: HTTP ${response.status()} ${page.url()}`)
          }
          await page.waitForTimeout(1000)
          await page.screenshot({
            path: `test-results/audit/${viewport.name}-${route.label}.png`,
            fullPage: true,
          })
        })
      }
    })
  }
})
