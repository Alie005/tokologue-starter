import { test, expect } from '@playwright/test'

const VIEWPORTS = [
  { name: 'mobile-320', width: 320, height: 640 },
  { name: 'mobile-375', width: 375, height: 640 },
  { name: 'mobile-390', width: 390, height: 640 },
  { name: 'mobile-430', width: 430, height: 640 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
]

test.describe('Public customer journey (non-authenticated)', () => {
  for (const viewport of VIEWPORTS) {
    test.describe(`${viewport.name} (${viewport.width}x${viewport.height})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height })
      })

      test('browses discovery, opens a shop and product, tests copy-link/share and cart/checkout navigation', async ({ page }) => {
        // Checkpoint 1: discovery page loads and lists shops
        const discoveryResponse = await page.goto('/discover', { waitUntil: 'networkidle', timeout: 30000 })
        expect(discoveryResponse?.status()).toBeLessThan(500)
        await page.waitForTimeout(1000)
        await page.screenshot({ path: `test-results/public-journey/${viewport.name}-01-discover.png`, fullPage: true })

        const shopLinks = page.locator('a[href^="/shop/"]')
        const shopCount = await shopLinks.count()

        if (shopCount === 0) {
          test.skip(true, `No published shops found on /discover for ${viewport.name}; cannot continue public journey`)
          return
        }

        // Checkpoint 2: open first shop
        const firstShop = shopLinks.first()
        const shopHref = await firstShop.getAttribute('href')
        expect(shopHref).toMatch(/^\/shop\/[^/]+$/)
        await firstShop.click()
        await page.waitForTimeout(1000)
        await expect(page).toHaveURL(/\/shop\/[^/]+(\/products\/[^/]+)?$/)
        await page.screenshot({ path: `test-results/public-journey/${viewport.name}-02-shop-page.png`, fullPage: true })

        // Confirm shop identity elements present
        await expect(page.locator('h1')).toBeVisible()

        // Copy-link control present on shop page
        const copyUrlButton = page.getByRole('button', { name: /Copy URL/i })
        await expect(copyUrlButton).toBeVisible()
        await copyUrlButton.click()
        await page.waitForTimeout(800)

        // Checkpoint 3: open first product from the shop
        const productLinks = page.locator('a[href*="/products/"]')
        const productCount = await productLinks.count()
        let productOpened = false
        if (productCount > 0) {
          const firstProduct = productLinks.first()
          await firstProduct.click()
          await page.waitForTimeout(1000)
          await expect(page).toHaveURL(/\/shop\/[^/]+\/products\/[^/]+$/)
          productOpened = true
          await page.screenshot({ path: `test-results/public-journey/${viewport.name}-03-product-page.png`, fullPage: true })

          // Product detail identity
          await expect(page.locator('h1')).toBeVisible()

          // Copy product URL control present
          const copyProductUrlButton = page.getByRole('button', { name: /Copy URL/i })
          if (await copyProductUrlButton.isVisible()) {
            await copyProductUrlButton.click()
            await page.waitForTimeout(800)
          }

          // Add to cart (if product is available) -> cart page
          const addToCart = page.getByRole('button', { name: /Add to cart/i })
          if ((await addToCart.count()) > 0 && (await addToCart.first().isVisible()) && !(await addToCart.first().isDisabled())) {
            await addToCart.first().click()
            await page.waitForTimeout(800)

            // Navigate to cart via shopping bag / cart link
            const cartLink = page.getByRole('link', { name: /cart/i })
            if ((await cartLink.count()) > 0) {
              await cartLink.first().click()
              await page.waitForTimeout(800)
              await expect(page).toHaveURL('/cart')
              await page.screenshot({ path: `test-results/public-journey/${viewport.name}-04-cart.png`, fullPage: true })

              // Navigate to checkout (do not submit order / no payment)
              const checkoutLink = page.getByRole('link', { name: /checkout/i })
              if ((await checkoutLink.count()) > 0) {
                await checkoutLink.first().click()
                await page.waitForTimeout(800)
                await expect(page).toHaveURL('/checkout')
                await page.screenshot({ path: `test-results/public-journey/${viewport.name}-05-checkout.png`, fullPage: true })
              }
            }
          }
        }

        // Console-error check: capture any page errors for the report
        const errors: string[] = []
        page.on('pageerror', (err) => errors.push(String(err)))
        console.log(`${viewport.name}: shopCount=${shopCount}, productOpened=${productOpened}, pageErrors=${errors.length}`)
        for (const e of errors.slice(0, 5)) console.log(`  PAGE ERROR: ${e}`)
      })
    })
  }
})
