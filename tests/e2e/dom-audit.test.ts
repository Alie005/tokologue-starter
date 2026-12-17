import { test } from '@playwright/test'
const VIEWPORTS = [
  { name: '320', width: 320, height: 640 },
  { name: '375', width: 375, height: 667 },
  { name: '390', width: 390, height: 844 },
]
const ROUTES = [
  { path: '/discover', label: 'discover' },
  { path: '/auth', label: 'auth' },
]
test('dom overflow audit', async ({ page }) => {
  for (const v of VIEWPORTS) {
    await page.setViewportSize({ width: v.width, height: v.height })
    for (const r of ROUTES) {
      await page.goto(r.path, { waitUntil: 'networkidle' })
      await page.waitForTimeout(800)
      const data = await page.evaluate(() => {
        const doc = document.documentElement
        const body = document.body
        const hOverflow = Math.max(doc.scrollWidth, body.scrollWidth) - doc.clientWidth
        const offenders: string[] = []
        document.querySelectorAll('body *').forEach((el) => {
          const rect = el.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0) {
            if (rect.right > doc.clientWidth + 2 || rect.left < -2) {
              const tag = el.tagName.toLowerCase()
              const cls = (el.className && typeof el.className === 'string') ? el.className.slice(0, 80) : ''
              const txt = (el.textContent || '').trim().slice(0, 40)
              offenders.push(`${tag}.${cls} [${Math.round(rect.left)},${Math.round(rect.right)}] "${txt}"`)
            }
          }
        })
        return { hOverflow, offenders: offenders.slice(0, 15), url: location.pathname, title: document.title }
      })
      console.log(`=== ${v.name} ${r.label} url=${data.url} overflow=${data.hOverflow} ===`)
      for (const o of data.offenders) console.log(`  OFFENDER: ${o}`)
    }
  }
})
