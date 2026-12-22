import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { LANDSCAPE, trayPoint } from '../src/features/whereItWent/card/geometry'
import { CARD_PALETTES, hexToRgbTuple } from '../src/features/whereItWent/tones'

test.use({ storageState: { cookies: [], origins: [] } })

/** Parse GIF89a Graphic Control Extension delays (in centiseconds) and NETSCAPE2.0 loop flag. */
function inspectGif(buf: Buffer): {
  header: string
  width: number
  height: number
  hasLoop: boolean
  totalDelayMs: number
  frames: number
} {
  const header = buf.subarray(0, 6).toString('ascii')
  const width = buf.readUInt16LE(6)
  const height = buf.readUInt16LE(8)
  const hasLoop = buf.includes(Buffer.from('NETSCAPE2.0', 'ascii'))
  let totalCs = 0
  let frames = 0
  // Walk Graphic Control Extensions (0x21 0xF9 0x04 <packed> <delayLo> <delayHi> <trans> 0x00)
  for (let i = 13; i + 7 < buf.length; i++) {
    if (buf[i] === 0x21 && buf[i + 1] === 0xf9 && buf[i + 2] === 0x04 && buf[i + 7] === 0x00) {
      totalCs += buf.readUInt16LE(i + 4)
      frames += 1
      i += 7
    }
  }
  return { header, width, height, hasLoop, totalDelayMs: totalCs * 10, frames }
}

test.describe('Where It Went public card maker @smoke', () => {
  test('opens on both /where-it-went and /#where-it-went without a login gate', async ({
    page,
  }) => {
    await page.goto('/where-it-went')
    await expect(page.getByTestId('where-it-went-page')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('where-it-went-canvas')).toBeVisible()

    await page.goto('/#where-it-went')
    await expect(page.getByTestId('where-it-went-page')).toBeVisible({ timeout: 30_000 })
  })

  test('exports a 2400x1800 Balanced PNG with Patina alloy counts 29/14/9/7/6/35 and icons in 5 coins on #100F0D ground', async ({
    page,
  }) => {
    await page.goto('/where-it-went')
    await expect(page.getByTestId('where-it-went-canvas')).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(400)

    const downloadPromise = page.waitForEvent('download')
    await page.getByTestId('wiw-export-png').click()
    const download = await downloadPromise
    const filePath = await download.path()
    expect(filePath).toBeTruthy()
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Playwright temp download path
    const bytes = readFileSync(filePath!)
    const dataUrl = `data:image/png;base64,${bytes.toString('base64')}`

    const pal = CARD_PALETTES.dark
    const targetMetals = pal.metals.map((hex) => [...hexToRgbTuple(hex)])
    const groundRgb = [...hexToRgbTuple(pal.ground)]
    const probePoints = []
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 10; col++) {
        const pt = trayPoint(col, row, 'column')
        probePoints.push({
          cx: (LANDSCAPE.x + pt.x * LANDSCAPE.k) * 2,
          cy: (LANDSCAPE.y + pt.y * LANDSCAPE.k) * 2,
          probeX: (LANDSCAPE.x + (pt.x + 17) * LANDSCAPE.k) * 2,
          probeY: (LANDSCAPE.y + pt.y * LANDSCAPE.k) * 2,
        })
      }
    }

    const analysis = await page.evaluate(
      async ({ url, metals, inkRgb, points }) => {
        const img = new Image()
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve()
          img.onerror = () => reject(new Error('png decode failed'))
          img.src = url
        })
        const c = document.createElement('canvas')
        c.width = img.naturalWidth
        c.height = img.naturalHeight
        const ctx = c.getContext('2d')!
        ctx.drawImage(img, 0, 0)

        const px = (x: number, y: number): [number, number, number] => {
          const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data
          return [d[0]!, d[1]!, d[2]!]
        }

        const ground = px(40, 40)
        const counts = new Array<number>(12).fill(0)
        let iconCoins = 0

        for (const p of points) {
          const [r, g, b] = px(p.probeX, p.probeY)
          let bestIdx = -1
          let bestDist = Infinity
          for (let m = 0; m < metals.length; m++) {
            const [mr, mg, mb] = metals[m]!
            const dist = Math.abs(r - mr!) + Math.abs(g - mg!) + Math.abs(b - mb!)
            if (dist < bestDist) {
              bestDist = dist
              bestIdx = m
            }
          }
          if (bestIdx >= 0 && bestDist <= 24) {
            counts[bestIdx] = (counts[bestIdx] ?? 0) + 1
          }

          // Check central icon region (+/- 16px in 2x export space) for dark ink (#100F0D)
          const box = ctx.getImageData(Math.round(p.cx - 16), Math.round(p.cy - 16), 32, 32).data
          let darkInkPx = 0
          for (let k = 0; k < box.length; k += 4) {
            const dr = Math.abs(box[k]! - inkRgb[0]!)
            const dg = Math.abs(box[k + 1]! - inkRgb[1]!)
            const db = Math.abs(box[k + 2]! - inkRgb[2]!)
            if (dr + dg + db <= 36) darkInkPx += 1
          }
          if (darkInkPx >= 12) iconCoins += 1
        }

        return { w: img.naturalWidth, h: img.naturalHeight, ground, counts, iconCoins }
      },
      { url: dataUrl, metals: targetMetals, inkRgb: groundRgb, points: probePoints }
    )

    expect(analysis.w).toBe(2400)
    expect(analysis.h).toBe(1800)
    expect(analysis.ground).toEqual([16, 15, 13]) // #100F0D
    expect(analysis.counts[0]).toBe(29) // Copper (Housing)
    expect(analysis.counts[1]).toBe(14) // Brass (Food)
    expect(analysis.counts[2]).toBe(9) // Cupronickel (Lifestyle)
    expect(analysis.counts[3]).toBe(7) // Bronze (Transport)
    expect(analysis.counts[4]).toBe(6) // Gunmetal (Bills & Subs)
    expect(analysis.counts[9]).toBe(35) // Verdigris (Kept)
    expect(analysis.iconCoins).toBe(5)
  })

  test('exports a valid endless 8.00s GIF loop', async ({ page }) => {
    await page.goto('/where-it-went')
    await expect(page.getByTestId('where-it-went-canvas')).toBeVisible({ timeout: 30_000 })

    const downloadPromise = page.waitForEvent('download', { timeout: 60_000 })
    await page.getByTestId('wiw-export-gif').click()
    const download = await downloadPromise
    const filePath = await download.path()
    expect(filePath).toBeTruthy()
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Playwright temp download path
    const gifInfo = inspectGif(readFileSync(filePath!))

    expect(gifInfo.header).toBe('GIF89a')
    expect(gifInfo.width).toBeGreaterThanOrEqual(800)
    expect(gifInfo.height).toBeGreaterThanOrEqual(600)
    expect(gifInfo.hasLoop).toBe(true)
    expect(gifInfo.totalDelayMs).toBe(8000)
  })

  test('renders real phone view at 390x844 @3x with 44px targets, four sheets, and 1080x1350 portrait export', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      hasTouch: true,
      storageState: { cookies: [], origins: [] },
    })
    const page = await context.newPage()
    await page.goto('/where-it-went')
    await expect(page.getByTestId('where-it-went-mobile')).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(350)

    // High-DPI coin canvas at 3x (>= 1060 physical pixels wide) and zero sideways scroll
    const metrics = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        '[data-test-id="where-it-went-canvas"]'
      )!
      const buttons = [...document.querySelectorAll<HTMLElement>('header a, header button, button')]
      const minTarget = Math.min(
        ...buttons
          .filter((el) => el.offsetParent !== null)
          .map((el) => el.getBoundingClientRect().height)
      )
      return {
        canvasWidth: canvas.width,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        minTarget,
      }
    })
    expect(metrics.canvasWidth).toBeGreaterThanOrEqual(1060)
    expect(metrics.overflow).toBeLessThanOrEqual(1)
    expect(metrics.minTarget).toBeGreaterThanOrEqual(44)

    // 1. Edit sheet via key row
    await page.getByTestId('wiw-key-housing').click()
    await expect(page.getByTestId('wiw-edit-sheet')).toBeVisible()
    await page.getByTestId('wiw-done').click()
    await expect(page.getByTestId('wiw-edit-sheet')).toBeHidden()

    // 2. Add sheet
    await page.getByTestId('wiw-key-add').click()
    await expect(page.getByTestId('wiw-add-sheet')).toBeVisible()
    await page.getByTestId('wiw-add-sheet-close').click()

    // 3. Options sheet
    await page.getByTestId('wiw-options-btn').click()
    await expect(page.getByTestId('wiw-options-sheet')).toBeVisible()
    await page.getByTestId('wiw-options-sheet-close').click()

    // 4. Share sheet -> 1080x1350 Portrait PNG download
    await page.getByTestId('wiw-share-btn').click()
    await expect(page.getByTestId('wiw-share-sheet')).toBeVisible()
    await page.waitForTimeout(250)

    const downloadPromise = page.waitForEvent('download')
    await page.getByTestId('wiw-export-png').click()
    const download = await downloadPromise
    const filePath = await download.path()
    expect(filePath).toBeTruthy()
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Playwright temp download path
    const pngBytes = readFileSync(filePath!)
    const dims = {
      w: pngBytes.readUInt32BE(16),
      h: pngBytes.readUInt32BE(20),
    }
    expect(dims).toEqual({ w: 1080, h: 1350 })

    await context.close()
  })

  test('hides Play under reduced motion on phone while keeping exports in Share sheet, and has no sideways scroll at 390px', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
      storageState: { cookies: [], origins: [] },
    })
    const page = await context.newPage()
    await page.goto('/where-it-went')
    await expect(page.getByTestId('where-it-went-mobile')).toBeVisible({ timeout: 30_000 })

    await page.getByTestId('wiw-options-btn').click()
    await expect(page.getByTestId('wiw-play')).toHaveCount(0)
    await page.getByTestId('wiw-options-sheet-close').click()

    await page.getByTestId('wiw-share-btn').click()
    await expect(page.getByTestId('wiw-export-png')).toBeVisible()
    await expect(page.getByTestId('wiw-export-gif')).toBeVisible()
    await page.getByTestId('wiw-share-sheet-close').click()

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
    expect(overflow).toBeLessThanOrEqual(1)
    await context.close()
  })
})
