import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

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

  test('exports a 2400x1800 Balanced PNG with 35 mint and 65 blue tokens on #0a0e1c ground', async ({
    page,
  }) => {
    await page.goto('/where-it-went')
    await expect(page.getByTestId('where-it-went-canvas')).toBeVisible({ timeout: 30_000 })
    // Wait briefly for WebGL swap or flat render + font warm-up
    await page.waitForTimeout(400)

    const downloadPromise = page.waitForEvent('download')
    await page.getByTestId('wiw-export-png').click()
    const download = await downloadPromise
    const filePath = await download.path()
    expect(filePath).toBeTruthy()
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Playwright temp download path
    const bytes = readFileSync(filePath!)
    const dataUrl = `data:image/png;base64,${bytes.toString('base64')}`

    const analysis = await page.evaluate(async (url) => {
      const img = new Image()
      await new Promise<void>((resolve, reject) => {
        img.onload = () => {
          resolve()
        }
        img.onerror = () => {
          reject(new Error('png decode failed'))
        }
        img.src = url
      })
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      const px = (ux: number, uy: number): [number, number, number] => {
        const d = ctx.getImageData(Math.round(ux * 2), Math.round(uy * 2), 1, 1).data
        return [d[0]!, d[1]!, d[2]!]
      }
      const ground = px(20, 20)
      let green = 0
      let blue = 0
      for (let row = 0; row < 10; row++) {
        for (let col = 0; col < 10; col++) {
          // Sample 18 units from cell centre (clear of central icons, inside flat radius)
          const cx = 104 + 56 * col
          const cy = 248 + 56 * row
          const [r, g, b] = px(cx + 16, cy - 8)
          if (g > 200 && g > b + 20) green += 1
          else if (b > 170 && b >= r) blue += 1
        }
      }
      return { w: img.naturalWidth, h: img.naturalHeight, ground, green, blue }
    }, dataUrl)

    expect(analysis.w).toBe(2400)
    expect(analysis.h).toBe(1800)
    expect(analysis.ground).toEqual([10, 14, 28]) // #0a0e1c
    expect(analysis.green).toBe(35)
    expect(analysis.blue).toBe(65)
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

  test('hides Play under reduced motion while keeping exports, and has no sideways scroll at 390px', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
      storageState: { cookies: [], origins: [] },
    })
    const page = await context.newPage()
    await page.goto('/where-it-went')
    await expect(page.getByTestId('where-it-went-page')).toBeVisible({ timeout: 30_000 })

    await expect(page.getByTestId('wiw-play')).toHaveCount(0)
    await expect(page.getByTestId('wiw-export-png')).toBeVisible()
    await expect(page.getByTestId('wiw-export-gif')).toBeVisible()

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
    expect(overflow).toBeLessThanOrEqual(1)
    await context.close()
  })
})
