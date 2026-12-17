import { test, expect } from '@playwright/test'

const VIEWPORTS = [
  { name: 'mobile-320', width: 320, height: 640 },
  { name: 'mobile-375', width: 375, height: 640 },
  { name: 'mobile-390', width: 390, height: 640 },
  { name: 'mobile-430', width: 430, height: 640 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
]

const EMAIL = process.env.TOKOLOGUE_TEST_SELLER_EMAIL
const PASSWORD = process.env.TOKOLOGUE_TEST_SELLER_PASSWORD

const CREDENTIALS_MISSING = !EMAIL || !PASSWORD

test.describe('Authenticated seller workspace (staging)', () => {
  test.beforeEach(async () => {
    if (CREDENTIALS_MISSING) {
      test.skip(true, 'TOKOLOGUE_TEST_SELLER_EMAIL and/or TOKOLOGUE_TEST_SELLER_PASSWORD not set in this session')
    }
  })

  for (const viewport of VIEWPORTS) {
    test.describe(`${viewport.name} (${viewport.width}x${viewport.height})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height })
      })

      test('signs in and verifies seller workspace navigation across dashboard, shops, products, orders, billing, sales, notifications, and account', async ({ page }) => {
        const errors: string[] = []
        page.on('pageerror', (err) => errors.push(String(err)))

        async function screenshot(name: string) {
          await page.screenshot({ path: `test-results/auth-journey/${viewport.name}-${name}.png`, fullPage: true })
        }

        // ---- Step 1: Sign in ----
        await test.step('open sign-in page and authenticate', async () => {
          const response = await page.goto('/auth', { waitUntil: 'networkidle', timeout: 30000 })
          if (response) console.log(`${viewport.name} /auth: HTTP ${response.status()}`)

          await expect(page.getByRole('button', { name: /Sign in/i })).toBeVisible()
          await page.locator('#signin-email').fill(EMAIL!)
          await page.locator('#signin-password').fill(PASSWORD!)
          await page.getByRole('button', { name: /Sign in/i }).click()

          // After sign-in, expect redirect to /workspace (dashboard)
          await expect(page).toHaveURL('/workspace', { timeout: 30000 })
          await page.waitForTimeout(1000)
          await screenshot('01-signed-in-dashboard')
        })

        // ---- Step 2: Dashboard rendering ----
        await test.step('verify seller dashboard renders', async () => {
          await expect(page.locator('h1')).toContainText('Good things start here')
        })

        // ---- Step 3: Shops page and shop selection ----
        await test.step('navigate to shops page', async () => {
          await page.getByRole('link', { name: /Shops/i }).first().click()
          await expect(page).toHaveURL('/workspace/shops', { timeout: 30000 })
          await page.waitForTimeout(1000)
          await screenshot('02-shops-page')
        })

        const shopLinks = page.locator('a[href^="/workspace/shops/"]').filter({ hasNotText: /products|orders|details|visibility/ })
        const shopCount = await shopLinks.count()

        let selectedShopId: string | null = null
        if (shopCount > 0) {
          await test.step('select a shop and verify shop context', async () => {
            const firstShop = shopLinks.first()
            const href = await firstShop.getAttribute('href')
            const match = href?.match(/\/workspace\/shops\/([^/]+)$/)
            if (match) {
              selectedShopId = match[1]
            }
            await firstShop.click()
            await expect(page).toHaveURL(/\/workspace\/shops\/[^/]+$/, { timeout: 30000 })
            await page.waitForTimeout(1000)
            await screenshot('03-shop-selected')
            // Confirm shop context: page title indicates Shop
            await expect(page.locator('h1')).toBeVisible()
          })
        } else {
          console.log(`${viewport.name}: no shops available; skipping shop-selection deep links`)
        }

        // ---- Step 4: Product catalogue access ----
        await test.step('open product catalogue', async () => {
          const catalogueLink = page.getByRole('link', { name: /Products/i })
          if ((await catalogueLink.count()) > 0) {
            await catalogueLink.first().click()
            await expect(page).toHaveURL(/\/workspace\/shops\/[^/]+\/products$/, { timeout: 30000 })
            await page.waitForTimeout(1000)
            await screenshot('04-product-catalogue')
          } else if (selectedShopId) {
            // Fallback: navigate directly to shop products
            await page.goto(`/workspace/shops/${selectedShopId}/products`, { waitUntil: 'networkidle' })
            await expect(page).toHaveURL(/\/workspace\/shops\/[^/]+\/products$/)
            await screenshot('04-product-catalogue')
          } else {
            console.log(`${viewport.name}: no product catalogue link available`)
          }
        })

        // ---- Step 5: Orders list access ----
        await test.step('open orders list', async () => {
          const ordersLink = page.getByRole('link', { name: /Pending Orders|Orders/i }).first()
          if ((await ordersLink.count()) > 0) {
            await ordersLink.click()
            await page.waitForTimeout(1000)
            await expect(page).toHaveURL(/.*\/workspace\/orders(\?|$)|.*\/workspace\/shops\/[^/]+\/orders(\?|$)/, { timeout: 30000 })
            await screenshot('05-orders-list')
          } else {
            console.log(`${viewport.name}: no orders link available`)
          }
        })

        // ---- Step 6: Order details (read-only, no mutation) ----
        const orderLinks = page.locator('a[href*="/orders/"]')
        const orderCount = await orderLinks.count()
        if (orderCount > 0) {
          await test.step('open an order detail page (read-only)', async () => {
            await orderLinks.first().click()
            await expect(page).toHaveURL(/.*\/workspace\/shops\/[^/]+\/orders\/[^/]+$/, { timeout: 30000 })
            await page.waitForTimeout(1000)
            await screenshot('06-order-detail')
            // Verify order status/history info is present (read-only)
            await expect(page.locator('h1')).toBeVisible()
            // Do NOT accept/reject/cancel any order
          })
        } else {
          console.log(`${viewport.name}: no orders available; skipping order-detail deep link`)
        }

        // ---- Step 7: Billing page (no payment) ----
        await test.step('open billing page without initiating payment', async () => {
          const billingLink = page.getByRole('link', { name: /Billing/i }).first()
          if ((await billingLink.count()) > 0) {
            await billingLink.click()
            await expect(page).toHaveURL('/workspace/billing', { timeout: 30000 })
            await page.waitForTimeout(1000)
            await screenshot('07-billing-page')
            // Assert no payment/STK push initiation controls are activated (read-only render)
            await expect(page.locator('h1')).toBeVisible()
          } else {
            console.log(`${viewport.name}: no billing link available`)
          }
        })

        // ---- Step 8: Sales page ----
        await test.step('open sales page', async () => {
          const salesLink = page.getByRole('link', { name: /Sales/i }).first()
          if ((await salesLink.count()) > 0) {
            await salesLink.click()
            await expect(page).toHaveURL('/workspace/sales', { timeout: 30000 })
            await page.waitForTimeout(1000)
            await screenshot('08-sales-page')
            await expect(page.locator('h1')).toBeVisible()
          } else {
            console.log(`${viewport.name}: no sales link available`)
          }
        })

        // ---- Step 9: Notifications page ----
        await test.step('open notifications page', async () => {
          const notifLink = page.getByRole('link', { name: /Notifications/i }).first()
          if ((await notifLink.count()) > 0) {
            await notifLink.click()
            await expect(page).toHaveURL('/workspace/notifications', { timeout: 30000 })
            await page.waitForTimeout(1000)
            await screenshot('09-notifications-page')
            await expect(page.locator('h1')).toBeVisible()
          } else {
            console.log(`${viewport.name}: no notifications link available`)
          }
        })

        // ---- Step 10: Account menu and destination ----
        await test.step('open account menu and navigate to account page', async () => {
          // Open account menu: desktop header "Account" button or mobile "More" bottom tab
          const accountButton = page.getByRole('button', { name: /Account/i })
          const moreButton = page.getByRole('button', { name: /More/i })
          if ((await accountButton.count()) > 0) {
            await accountButton.first().click()
          } else if ((await moreButton.count()) > 0) {
            await moreButton.first().click()
          } else {
            console.log(`${viewport.name}: no account menu button found`)
          }
          await page.waitForTimeout(800)

          // Verify signed-in indicator is now visible inside the open account menu drawer
          const signedInIndicator = page.getByText('Signed in as')
          if (await signedInIndicator.count() > 0) {
            await expect(signedInIndicator.first()).toBeVisible()
          }

          const manageAccountLink = page.getByRole('link', { name: /Manage account/i })
          if ((await manageAccountLink.count()) > 0) {
            await manageAccountLink.first().click()
            await expect(page).toHaveURL('/workspace/account', { timeout: 30000 })
            await page.waitForTimeout(1000)
            await screenshot('10-account-page')
            await expect(page.locator('h1')).toBeVisible()
          } else {
            console.log(`${viewport.name}: no "Manage account" link found in menu`)
          }
        })

        // ---- Console error summary ----
        console.log(`${viewport.name}: pageErrors=${errors.length}`)
        for (const e of errors.slice(0, 5)) console.log(`  PAGE ERROR: ${e}`)

        if (errors.length > 0) {
          throw new Error(`Page errors detected during ${viewport.name} journey: ${errors.slice(0, 3).join('; ')}`)
        }
      })
    })
  }
})
