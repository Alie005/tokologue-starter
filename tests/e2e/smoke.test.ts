import { test, expect } from '@playwright/test'

test('Tokologue application renders and displays browser info', async ({ page, browserName }) => {
  await page.goto('/')

  // Confirm the application renders
  await expect(page).toHaveTitle(/Tokologue/i)

  // Capture a screenshot
  await page.screenshot({ path: 'test-results/smoke-screenshot.png', fullPage: true })

  // Report browser and viewport information
  const viewport = page.viewportSize()
  console.log(`Browser: ${browserName}`)
  console.log(`Viewport: ${viewport?.width}x${viewport?.height}`)
  console.log(`URL: ${page.url()}`)
})
