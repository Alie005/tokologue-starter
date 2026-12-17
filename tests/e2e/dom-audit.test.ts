import { expect, test } from '@playwright/test'

test.use({ screenshot: 'off', video: 'off' })

const VIEWPORTS = [
  { name: '320', width: 320, height: 640 },
  { name: '375', width: 375, height: 667 },
  { name: '390', width: 390, height: 844 },
  { name: '430', width: 430, height: 932 },
  { name: '768', width: 768, height: 1024 },
  { name: '1440', width: 1440, height: 1000 },
]
const ROUTES = [
  { path: '/', label: 'landing' },
  { path: '/discover', label: 'discover' },
  { path: '/auth', label: 'auth' },
]
test('landing layout and DOM overflow audit', async ({ page }) => {
  for (const v of VIEWPORTS) {
    await page.setViewportSize({ width: v.width, height: v.height })
    for (const r of ROUTES) {
      await page.goto(r.path, { waitUntil: 'networkidle' })
      const data = await page.evaluate(() => {
        const doc = document.documentElement
        const body = document.body
        const hOverflow = Math.max(doc.scrollWidth, body.scrollWidth) - doc.clientWidth
        const offenders: string[] = []
        document.querySelectorAll('body *').forEach((el) => {
          const rect = el.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0 && (rect.right > doc.clientWidth + 2 || rect.left < -2)) {
            const tag = el.tagName.toLowerCase()
            const cls = (el.className && typeof el.className === 'string') ? el.className.slice(0, 80) : ''
            const txt = (el.textContent || '').trim().slice(0, 40)
            offenders.push(`${tag}.${cls} [${Math.round(rect.left)},${Math.round(rect.right)}] "${txt}"`)
          }
        })
        const sections = [...document.querySelectorAll('main section')]
        const seller = sections[0]?.getBoundingClientRect()
        const customer = sections[1]?.getBoundingClientRect()
        const grid = sections[0]?.parentElement
        const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0
        const sectionStyles = sections.map((section) => getComputedStyle(section))
        return {
          hOverflow,
          offenders: offenders.slice(0, 15),
          url: location.pathname,
          title: document.title,
          columns,
          sellerLeft: seller?.left,
          customerLeft: customer?.left,
          sellerTop: seller?.top,
          customerTop: customer?.top,
          sectionStyles: sectionStyles.map((style) => ({
            backgroundColor: style.backgroundColor,
            borderWidth: style.borderWidth,
            boxShadow: style.boxShadow,
          })),
        }
      })
      console.log(`=== ${v.name} ${r.label} url=${data.url} overflow=${data.hOverflow} ===`)
      for (const o of data.offenders) console.log(`  OFFENDER: ${o}`)

      if (r.path === '/') {
        expect(data.hOverflow, `landing horizontal overflow at ${v.width}px`).toBeLessThanOrEqual(0)
        await expect(page.locator('header')).toHaveCount(0)
        await expect(page.locator('footer')).toHaveCount(0)
        await expect(page.getByRole('link', { name: 'Seller sign-in' })).toHaveAttribute('href', '/auth')
        await expect(page.getByRole('heading', { name: 'Sellers' })).toBeVisible()
        await expect(page.getByRole('heading', { name: 'Customers' })).toBeVisible()
        await expect(page.getByRole('link', { name: /Browse shops/i })).toHaveAttribute('href', '/discover')
        expect(data.columns, `two columns at ${v.width}px`).toBe(v.width >= 768 ? 2 : 1)
        for (const style of data.sectionStyles) {
          expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)')
          expect(style.borderWidth).toBe('0px')
          expect(style.boxShadow).toBe('none')
        }
        if (v.width >= 768) {
          expect(data.sellerLeft).toBeLessThan(data.customerLeft ?? 0)
        } else {
          expect(data.sellerTop).toBeLessThan(data.customerTop ?? 0)
        }
      }
      if (r.path === '/auth') {
        expect(page.url()).toContain('/auth')
        await expect(page.locator('main')).toBeVisible()
        await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
        await expect(page.getByLabel('Email')).toBeVisible()
        await expect(page.getByLabel('Password')).toBeVisible()
      }
      if (r.path === '/discover') {
        await expect(page.getByRole('banner')).toBeVisible()
        await expect(page.getByRole('contentinfo')).toBeVisible()
        await expect(page.getByRole('navigation', { name: 'Customer' })).toHaveCount(0)
        await expect(page.getByText('Tokologue discovery')).toBeVisible()
        await expect(page.getByText("Pick a shop, see what's in stock, and send your order.")).toBeVisible()
        await expect(page.getByRole('searchbox', { name: 'Search shops' })).toBeVisible()
        await expect(page.getByRole('button', { name: 'Search' })).toBeVisible()
        await expect(page.getByText('Browse tools')).toHaveCount(0)
        await expect(page.getByRole('region', { name: 'Shop results and pagination' })).toBeVisible()
        await expect(page.getByText('Collection:')).toBeVisible()
        await expect(page.getByText('Delivery:')).toBeVisible()
        const signInLinks = page.getByRole('link', { name: 'Seller sign in' })
        await expect(signInLinks).toHaveCount(2)
        expect(await signInLinks.evaluateAll((links) => links.every((link) => link.getAttribute('href') === '/auth'))).toBe(true)
      }
    }
  }
})
