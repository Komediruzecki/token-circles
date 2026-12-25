/**
 * The page's ground is lit (styles/ground.css, components/Ground), and words stand straight on it:
 * page titles, section headings, the setup wizard. So nothing bright is drawn where words can be.
 * Dark's thin rim keeps to the corner beside the page's column, and Dusk's last light to the foot of
 * the screen. These browsers have no graphics chip, so what they show is the stylesheet's still
 * picture; it once drew the rim right across the setup wizard's title, which read at 1:1.
 */
import { expect, test } from '@playwright/test'
import { atRest, gotoServerless } from './test-helpers'

const SIZES = [
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1440, height: 900 },
]

for (const theme of ['dark', 'dusk', 'patina', 'light']) {
  test(`the faintest words read anywhere on the ground, ${theme}`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.addInitScript((id) => {
      localStorage.setItem('finance-theme', id)
    }, theme)
    await page.setViewportSize(SIZES[0])
    await gotoServerless(page, 'bills', 'bills-header')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    // Its light is on, and nothing but the ground shows.
    await expect
      .poll(() => page.evaluate(() => 'lit' in document.documentElement.dataset))
      .toBe(true)
    await page.addStyleTag({
      content: 'body, body *, body::before { visibility: hidden !important }',
    })
    for (const size of SIZES) {
      await page.setViewportSize(size)
      await atRest(page)
      const png = (await page.screenshot({ scale: 'css' })).toString('base64')
      const { worst, at, brightestInCorner } = await page.evaluate(
        async ({ png, theme }) => {
          const img = new Image()
          img.src = `data:image/png;base64,${png}`
          await img.decode()
          const { naturalWidth: w, naturalHeight: h } = img
          const canvas = document.createElement('canvas')
          canvas.width = w
          canvas.height = h
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!
          const lin = (v: number) =>
            v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4
          const lum = (r: number, g: number, b: number) =>
            0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
          ctx.fillStyle = getComputedStyle(document.documentElement)
            .getPropertyValue('--text-muted')
            .trim()
          ctx.fillRect(0, 0, 1, 1)
          const [tr, tg, tb] = ctx.getImageData(0, 0, 1, 1).data
          const words = lum(tr, tg, tb)
          ctx.drawImage(img, 0, 0)
          const { data } = ctx.getImageData(0, 0, w, h)
          // Where no words stand: beside the column on a wide screen, the strip's end on a phone.
          const corner = (x: number, y: number) =>
            w >= 1100 ? x >= w - 112 : w < 600 && y < 52 && x > w * 0.55
          // Dusk's sun has just gone under the foot of the screen.
          const foot = theme === 'dusk' ? h * 0.95 : h
          let worst = Infinity
          let at = ''
          let brightestInCorner = 0
          for (let y = 0; y < foot; y++) {
            for (let x = 0; x < w; x++) {
              const i = (y * w + x) * 4
              const ground = lum(data[i], data[i + 1], data[i + 2])
              if (corner(x, y)) {
                brightestInCorner = Math.max(brightestInCorner, ground)
                continue
              }
              const ratio = (Math.max(words, ground) + 0.05) / (Math.min(words, ground) + 0.05)
              if (ratio < worst) {
                worst = ratio
                at = `${String(x)}, ${String(y)}`
              }
            }
          }
          return { worst, at, brightestInCorner }
        },
        { png, theme }
      )
      const where = `${theme} at ${String(size.width)} px`
      expect(worst, `${where}: at ${at}`).toBeGreaterThanOrEqual(4.5)
      // The eclipse is there all the same, where the corner has room for it.
      if (theme === 'dark' && size.width !== 820)
        expect(brightestInCorner, `${where}: the rim`).toBeGreaterThan(0.6)
    }
  })
}
