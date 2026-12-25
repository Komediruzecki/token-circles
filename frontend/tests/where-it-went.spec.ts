import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { LANDSCAPE, trayWindow } from '../src/features/whereItWent/card/geometry'
import { buildRingProjection, projectWorldPoint } from '../src/features/whereItWent/run/pick'
import { buildRingSlots, computeCoinWorldPose } from '../src/features/whereItWent/run/ringLayout'
import type { CardLayoutModel, CardRow, TrayCell } from '../src/features/whereItWent/model'

/** Pure-data Balanced preset layout (29 Housing copper, 14 Food, 9 Lifestyle, 7 Transport, 6 Bills, 35 Kept) without importing Solid JSX components into Node. */
function balancedLayoutFixture(): CardLayoutModel {
  const groups: Array<{ id: string; count: number; tone: 0 | 1 | 2 | 3 | 4 }> = [
    { id: 'housing', count: 29, tone: 0 },
    { id: 'food', count: 14, tone: 1 },
    { id: 'lifestyle', count: 9, tone: 2 },
    { id: 'transport', count: 7, tone: 3 },
    { id: 'bills', count: 6, tone: 4 },
  ]
  const rows: CardRow[] = groups.map((g) => ({
    key: g.id,
    label: g.id,
    face: { id: g.id },
    tone: g.tone,
    tokens: g.count,
    inTray: g.count,
    money: { month: 0, year: 0 },
  }))
  const cells: TrayCell[] = []
  for (let rowIndex = 0; rowIndex < groups.length; rowIndex++) {
    const g = groups[rowIndex]!
    for (let k = 0; k < g.count; k++) {
      cells.push({ col: 0, row: 0, kind: 'spent', rowIndex, start: k === 0 })
    }
  }
  while (cells.length < 100) {
    cells.push({ col: 0, row: 0, kind: 'kept', rowIndex: -1, start: false })
  }
  return {
    lead: 'month',
    scale: 'income',
    income: { month: 460_000, year: 5_520_000 },
    spent: { month: 301_000, year: 3_612_000 },
    kept: { month: 159_000, year: 1_908_000 },
    tokenCents: { month: 4_600, year: 55_200 },
    spentTokens: 65,
    keptTokens: 35,
    overflowMore: 0,
    rows,
    cells,
    overflow: [],
    isEmpty: false,
  }
}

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

  test('exports a 2400x1800 Still Standing PNG with PBR metal luminance range, data-standing=35, and Dark look ground', async ({
    page,
  }) => {
    await page.goto('/where-it-went')
    const canvas = page.getByTestId('where-it-went-canvas')
    await expect(canvas).toBeVisible({ timeout: 30_000 })
    await page.getByTestId('wiw-theme-dark').click()
    await expect(canvas).toHaveAttribute('data-standing', '35')
    await page.waitForTimeout(600)

    const downloadPromise = page.waitForEvent('download')
    await page.getByTestId('wiw-export-png').click()
    const download = await downloadPromise
    const filePath = await download.path()
    expect(filePath).toBeTruthy()
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Playwright temp download path
    const bytes = readFileSync(filePath!)
    const dataUrl = `data:image/png;base64,${bytes.toString('base64')}`

    // Project exact 3D centers of the 29 copper coins and 35 standing verdigris coins into 2400x1800 PNG
    const balLayout = balancedLayoutFixture()
    const ring = buildRingSlots(balLayout, () => -1, 1.0, 0)
    const win = trayWindow('column')
    const cam = buildRingProjection(win.w / win.h, 'column', false)

    const copperPoints: Array<{ x: number; y: number }> = []
    const keptPoints: Array<{ x: number; y: number }> = []
    for (const slot of ring.slots) {
      const pose = computeCoinWorldPose(
        slot.ringRadius,
        slot.coinRadius,
        slot.coinThickness,
        slot.phiRad,
        slot.restTiltDeg
      )
      const pt = projectWorldPoint(cam, { x: pose.cx, y: pose.cy, z: pose.cz })
      const pxX = (LANDSCAPE.x + pt.u * win.w * LANDSCAPE.k) * 2
      const pxY = (LANDSCAPE.y + pt.v * win.h * LANDSCAPE.k) * 2
      if (slot.kind === 'spent' && slot.metal === 0) copperPoints.push({ x: pxX, y: pxY })
      if (slot.kind === 'kept') keptPoints.push({ x: pxX, y: pxY })
    }

    const analysis = await page.evaluate(
      async ({ url, copperPts, keptPts }) => {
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

        const groundData = ctx.getImageData(40, 40, 1, 1).data
        const ground = [groundData[0]!, groundData[1]!, groundData[2]!]

        const samplePatch = (cx: number, cy: number, half: number) => {
          const d = ctx.getImageData(
            Math.round(cx - half),
            Math.round(cy - half),
            half * 2 + 1,
            half * 2 + 1
          ).data
          let minL = 255
          let maxL = 0
          let sumL = 0
          let sumR = 0
          let sumG = 0
          let sumB = 0
          let count = 0
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i]!
            const g = d[i + 1]!
            const b = d[i + 2]!
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
            if (lum < minL) minL = lum
            if (lum > maxL) maxL = lum
            sumL += lum
            sumR += r
            sumG += g
            sumB += b
            count += 1
          }
          return {
            minL,
            maxL,
            meanL: sumL / Math.max(1, count),
            meanR: sumR / Math.max(1, count),
            meanG: sumG / Math.max(1, count),
            meanB: sumB / Math.max(1, count),
          }
        }

        let copperMin = 255
        let copperMax = 0
        const copperMeans: number[] = []
        for (const p of copperPts) {
          const s = samplePatch(p.x, p.y, 14)
          if (s.minL < copperMin) copperMin = s.minL
          if (s.maxL > copperMax) copperMax = s.maxL
          copperMeans.push(s.meanL)
        }
        let neighborDiffSum = 0
        for (let i = 1; i < copperMeans.length; i++) {
          neighborDiffSum += Math.abs(copperMeans[i]! - copperMeans[i - 1]!)
        }
        const meanNeighborDiff = neighborDiffSum / Math.max(1, copperMeans.length - 1)

        let keptBluePixels = 0
        let keptLumaSum = 0
        let keptPixelCount = 0
        for (const p of keptPts) {
          const sx = Math.max(0, Math.round(p.x - 10))
          const sy = Math.max(0, Math.round(p.y - 10))
          const data = ctx.getImageData(sx, sy, 21, 21).data
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i]!
            const g = data[i + 1]!
            const b = data[i + 2]!
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
            keptLumaSum += lum
            keptPixelCount += 1
            if (b > r + 20 && b > 80) keptBluePixels += 1
          }
        }

        return {
          w: img.naturalWidth,
          h: img.naturalHeight,
          ground,
          copperRange: copperMax - copperMin,
          meanNeighborDiff,
          keptBluePixels,
          keptMeanLuma: keptLumaSum / Math.max(1, keptPixelCount),
        }
      },
      { url: dataUrl, copperPts: copperPoints, keptPts: keptPoints }
    )

    expect(analysis.w).toBe(2400)
    expect(analysis.h).toBe(1800)
    // Dark look lit navy ground (#0f1c40 card + top-right #d4e5ff lamp)
    expect(analysis.ground[2]!).toBeGreaterThan(analysis.ground[0]! + 25)
    expect(analysis.ground[2]!).toBeGreaterThan(analysis.ground[1]! + 15)
    expect(analysis.copperRange).toBeGreaterThanOrEqual(100)
    expect(analysis.meanNeighborDiff).toBeGreaterThanOrEqual(3)
    expect(analysis.keptBluePixels).toBeGreaterThanOrEqual(400)
    expect(analysis.keptMeanLuma).toBeGreaterThanOrEqual(47)
  })

  test('exports a valid endless 8.00s GIF loop', async ({ page }) => {
    test.setTimeout(180_000)
    await page.goto('/where-it-went')
    await expect(page.getByTestId('where-it-went-canvas')).toBeVisible({ timeout: 30_000 })

    const downloadPromise = page.waitForEvent('download', { timeout: 150_000 })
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
