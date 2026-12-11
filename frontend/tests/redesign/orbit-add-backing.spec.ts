import { expect, test } from '@playwright/test'
import { fanSettled, openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { BrowserContext, Page } from '@playwright/test'

/**
 * The backing behind the open add fan (components/OrbitAdd, .scrim), measured on the pixels the
 * browser draws, with the redesign gate open. Signed in as the fixture account, whose seed puts
 * bills, accounts and amounts next to the fan.
 *
 * - The fan's box is every disc and pill and the button, 8 px round them; on a phone it runs on to
 *   the right edge, the full width the pills reach. Over it no page text reads above 1.3:1. Each
 *   page text box that meets the box is drawn twice, as it is and with its glyphs left out, and
 *   the strongest pixel the glyphs change gives the contrast the text reads at.
 * - Beyond the box the backing eases into the page's dimming with no edge. On a blank white page
 *   the backing's density is read along rays from the button: it never rises, it falls without a
 *   step or a kink, and far from the fan it is the page's dimming, 0.6 in the light theme and 0.7
 *   in the dark, in the rail's navy.
 */

const SIZES = [
  { name: 'desktop', viewport: { width: 1280, height: 720 } },
  { name: 'phone', viewport: { width: 390, height: 844 } },
] as const
const THEMES = ['light', 'dark'] as const
/** Bills has three chips, Accounts and Portfolio two; the seed puts amounts beside the fan on each. */
const PAGES = [
  { route: 'bills', ready: 'bills-header' },
  { route: 'accounts', ready: 'accounts-header' },
  { route: 'portfolio', ready: 'portfolio-header' },
] as const

/** The most a page text may read at over the fan's box. */
const MOST_TEXT_CONTRAST = 1.3
/** The least density of the backing over the fan's box. */
const LEAST_BACKING = 0.9
/** How dimmed the page beyond the fan is, as drawn. */
const DIMMING = { light: 0.6, dark: 0.7 } as const

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
interface TextBox extends Box {
  text: string
}

/** A screenshot of the viewport once two in a row come out the same. */
async function steadyShot(page: Page, scale: 'css' | 'device' = 'device'): Promise<Buffer> {
  let last = await page.screenshot({ animations: 'disabled', caret: 'hide', scale })
  for (let i = 0; i < 5; i++) {
    const next = await page.screenshot({ animations: 'disabled', caret: 'hide', scale })
    if (next.equals(last)) return next
    last = next
  }
  throw new Error('the screen did not hold still for two screenshots in a row')
}

async function openFan(page: Page) {
  // From the keyboard, so the pointer rests on nothing the shots would catch changing.
  await orbitAdd(page).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu', { name: 'Add' })).toBeVisible()
  await fanSettled(page)
}

/** The fan's box: every disc and pill and the button, 8 px round them, in CSS pixels. */
function fanBox(page: Page): Promise<Box> {
  return page.evaluate(() => {
    const fan = document.querySelector('[data-test-id="orbit-add-fan"]')
    const button = document.querySelector('[data-test-id="orbit-add-btn"]')
    if (!fan || !button) throw new Error('no fan')
    const parts = [button, ...fan.querySelectorAll('[role="menuitem"], [role="menuitem"] *')]
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
    for (const part of parts) {
      const r = part.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      box.left = Math.min(box.left, r.left)
      box.top = Math.min(box.top, r.top)
      box.right = Math.max(box.right, r.right)
      box.bottom = Math.max(box.bottom, r.bottom)
    }
    const phone = window.innerWidth <= 768
    return {
      left: Math.max(0, box.left - 8),
      top: Math.max(0, box.top - 8),
      right: phone ? window.innerWidth : Math.min(window.innerWidth, box.right + 8),
      bottom: Math.min(window.innerHeight, box.bottom + 8),
    }
  })
}

/** Every page text box that meets `box`, cut to the part inside it. The fan's own text is not the page's. */
function textBoxesIn(page: Page, box: Box): Promise<TextBox[]> {
  return page.evaluate((box) => {
    const fan = document.querySelector('[data-test-id="orbit-add-fan"]')
    const button = document.querySelector('[data-test-id="orbit-add-btn"]')
    const found: { text: string; left: number; top: number; right: number; bottom: number }[] = []
    const add = (text: string, r: DOMRect) => {
      const left = Math.max(r.left, box.left)
      const top = Math.max(r.top, box.top)
      const right = Math.min(r.right, box.right)
      const bottom = Math.min(r.bottom, box.bottom)
      if (right - left < 1 || bottom - top < 1) return
      found.push({ text: text.slice(0, 40), left, top, right, bottom })
    }
    const mine = (node: Node) => fan?.contains(node) === true || button?.contains(node) === true
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? ''
      if (!text || mine(node)) continue
      range.selectNodeContents(node)
      for (const r of range.getClientRects()) add(text, r)
    }
    for (const field of document.querySelectorAll<HTMLInputElement>('input, textarea, select')) {
      if (mine(field) || !field.value) continue
      add(field.value, field.getBoundingClientRect())
    }
    return found
  }, box)
}

/** Page text without its glyphs: everything but the fan and the button. */
const NO_PAGE_GLYPHS = `
  * { -webkit-text-fill-color: transparent !important; text-shadow: none !important;
      text-decoration-color: transparent !important; caret-color: transparent !important; }
  svg text { fill-opacity: 0 !important; stroke-opacity: 0 !important; }
  [data-test-id="orbit-add-fan"], [data-test-id="orbit-add-fan"] *,
  [data-test-id="orbit-add-btn"], [data-test-id="orbit-add-btn"] * {
    -webkit-text-fill-color: currentcolor !important;
  }`

/** A blank white page with only the backing drawn on it. */
const ONLY_THE_BACKING = `
  html, body { background: #fff !important; }
  body * { visibility: hidden !important; }
  [data-test-id="orbit-add-scrim"] { visibility: visible !important; }`

interface Shot {
  data: Uint8ClampedArray
  width: number
  height: number
}

/**
 * Run `measure` on the screenshots, decoded in a blank page of the same browser. It runs there,
 * so it uses nothing from this file: it finds the shots, in the order given, in `shots`.
 */
async function inBlankPage<A, R>(
  context: BrowserContext,
  shots: Buffer[],
  measure: (arg: A) => R,
  arg: A
): Promise<R> {
  const helper = await context.newPage()
  try {
    await helper.evaluate(
      async (encoded) => {
        const decoded = await Promise.all(
          encoded.map(async (b64) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
            const bitmap = await window.createImageBitmap(
              new Blob([bytes], { type: 'image/png' }),
              {
                colorSpaceConversion: 'none',
                premultiplyAlpha: 'none',
              }
            )
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
            const ctx = canvas.getContext('2d')
            if (!ctx) throw new Error('no 2d context')
            ctx.drawImage(bitmap, 0, 0)
            const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
            return { data, width: bitmap.width, height: bitmap.height }
          })
        )
        Object.assign(globalThis, { shots: decoded })
      },
      shots.map((shot) => shot.toString('base64'))
    )
    return await helper.evaluate(measure as (arg: unknown) => R, arg as unknown)
  } finally {
    await helper.close()
  }
}

/** For each text box, the strongest contrast between a pixel its glyphs drew and the same pixel without them. */
function inkContrast({ boxes, scale }: { boxes: TextBox[]; scale: number }) {
  const [shown, bare] = (globalThis as unknown as { shots: Shot[] }).shots
  const linear = Array.from({ length: 256 }, (_, v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const luminance = (d: Uint8ClampedArray, i: number) =>
    0.2126 * linear[d[i]] + 0.7152 * linear[d[i + 1]] + 0.0722 * linear[d[i + 2]]
  return boxes.map((box) => {
    let strongest = 1
    let inked = 0
    const x1 = Math.min(shown.width, Math.ceil(box.right * scale))
    const y1 = Math.min(shown.height, Math.ceil(box.bottom * scale))
    for (let y = Math.floor(box.top * scale); y < y1; y++) {
      for (let x = Math.floor(box.left * scale); x < x1; x++) {
        const i = (y * shown.width + x) * 4
        const a = shown.data
        const b = bare.data
        if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue
        inked++
        const la = luminance(a, i)
        const lb = luminance(b, i)
        strongest = Math.max(strongest, (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05))
      }
    }
    return { text: box.text, contrast: Math.round(strongest * 1000) / 1000, inked }
  })
}

/**
 * The backing's density along rays from the button's centre, on a white page: up, left, and
 * towards the box's far corner. Each point is the mean over a 15 px strip across the ray and the
 * three channels of (255 - drawn) / (255 - navy). Also its density over the box, on a 16 px grid,
 * and in the viewport's far corner.
 */
function backingDensity({
  centre,
  box,
  navy,
}: {
  centre: { x: number; y: number }
  box: Box
  navy: [number, number, number]
}) {
  const [shot] = (globalThis as unknown as { shots: Shot[] }).shots
  const at = (x: number, y: number) => {
    const xi = Math.min(shot.width - 1, Math.max(0, Math.round(x)))
    const yi = Math.min(shot.height - 1, Math.max(0, Math.round(y)))
    const i = (yi * shot.width + xi) * 4
    return [0, 1, 2].map((c) => (255 - shot.data[i + c]) / (255 - navy[c]))
  }
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length
  const ray = (dx: number, dy: number) => {
    const length = Math.hypot(dx, dy)
    const [ux, uy] = [dx / length, dy / length]
    const out: number[] = []
    for (let r = 0; ; r++) {
      const x = centre.x + ux * r
      const y = centre.y + uy * r
      if (x < 0 || y < 0 || x >= shot.width || y >= shot.height) break
      const strip: number[] = []
      for (let k = -7; k <= 7; k++) strip.push(...at(x - uy * k, y + ux * k))
      out.push(mean(strip))
    }
    return out
  }
  // A kink is a change of slope: the second difference over 16 px, of the profile averaged over
  // 9 px along the ray so that one level of the screen's 8 bits does not count as one.
  const h = 16
  const shape = (raw: number[]) => {
    const values = raw.map((_, r) => mean(raw.slice(Math.max(0, r - 4), r + 5)))
    let kink = 0
    let kinkAt = 0
    let rise = 0
    for (let r = h; r + h < values.length; r++) {
      const bend = Math.abs(values[r + h] - 2 * values[r] + values[r - h])
      if (bend > kink) [kink, kinkAt] = [bend, r]
      rise = Math.max(rise, values[r + h] - values[r - h])
    }
    return { kink, kinkAt, rise }
  }
  const rays = {
    up: ray(0, -1),
    left: ray(-1, 0),
    corner: ray(box.left - centre.x, box.top - centre.y),
  }
  let least = 1
  let spread = 0
  for (let y = box.top; y <= box.bottom; y += 16) {
    for (let x = box.left; x <= box.right; x += 16) {
      const channels = at(x, y)
      least = Math.min(least, mean(channels))
      spread = Math.max(spread, Math.max(...channels) - Math.min(...channels))
    }
  }
  const far = mean([...at(4, 4), ...at(8, 8), ...at(4, 12), ...at(12, 4)])
  // How much of the screen is at the page's dimming, within 0.01 of the far corner.
  let points = 0
  let dimmed = 0
  for (let y = 0; y < shot.height; y += 8) {
    for (let x = 0; x < shot.width; x += 8) {
      points++
      if (Math.abs(mean(at(x, y)) - far) <= 0.01) dimmed++
    }
  }
  const round = (n: number) => Math.round(n * 10000) / 10000
  return {
    overBox: { least: round(least), channelSpread: round(spread) },
    far: round(far),
    shareAtDimming: round(dimmed / points),
    rays: Object.fromEntries(
      Object.entries(rays).map(([name, values]) => {
        const { kink, kinkAt, rise } = shape(values)
        return [name, { kink: round(kink), kinkAt, rise: round(rise), length: values.length }]
      })
    ),
  }
}

for (const { name, viewport } of SIZES) {
  for (const theme of THEMES) {
    test.describe(`the backing behind the fan on a ${name}, ${theme} theme`, () => {
      test.use({ viewport, deviceScaleFactor: 2 })

      for (const { route, ready } of PAGES) {
        test(`no text on ${route} reads above ${MOST_TEXT_CONTRAST}:1 over the fan`, async ({
          page,
          context,
        }) => {
          await openGate(page, { theme })
          await waitForApp(page, route, ready)
          await page.waitForLoadState('networkidle')
          await openFan(page)
          const box = await fanBox(page)
          const boxes = await textBoxesIn(page, box)
          const shown = await steadyShot(page)
          const style = await page.addStyleTag({ content: NO_PAGE_GLYPHS })
          const bare = await steadyShot(page)
          await style.evaluate((el) => el.parentNode?.removeChild(el))
          const read = await inBlankPage(context, [shown, bare], inkContrast, { boxes, scale: 2 })
          await test.info().attach('text-over-the-fan', {
            body: JSON.stringify({ box, read }, null, 2),
            contentType: 'application/json',
          })
          expect(read.filter((r) => r.contrast > MOST_TEXT_CONTRAST)).toEqual([])
        })
      }

      test('eases into the page dimming with no edge, and is dense over the fan', async ({
        page,
        context,
      }) => {
        await openGate(page, { theme })
        await waitForApp(page, 'bills')
        await openFan(page)
        const box = await fanBox(page)
        const centre = await orbitAdd(page).evaluate((el) => {
          const r = el.getBoundingClientRect()
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        })
        const navy = await page.evaluate(() => {
          const value = window
            .getComputedStyle(document.documentElement)
            .getPropertyValue('--sidebar-bg')
            .trim()
          const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value)
          if (!m) throw new Error(`--sidebar-bg is ${value}`)
          return [m[1], m[2], m[3]].map((hex) => parseInt(hex, 16)) as [number, number, number]
        })
        await page.addStyleTag({ content: ONLY_THE_BACKING })
        const shot = await steadyShot(page, 'css')
        const density = await inBlankPage(context, [shot], backingDensity, { centre, box, navy })
        await test.info().attach('backing-density', {
          body: JSON.stringify({ box, centre, navy, density }, null, 2),
          contentType: 'application/json',
        })

        expect(density.overBox.least).toBeGreaterThanOrEqual(LEAST_BACKING)
        // The rail's navy: each channel gives the same density.
        expect(density.overBox.channelSpread).toBeLessThan(0.03)
        expect(Math.abs(density.far - DIMMING[theme])).toBeLessThan(0.015)
        for (const [ray, { kink, rise }] of Object.entries(density.rays)) {
          expect.soft(rise, `${ray}: never rises away from the fan`).toBeLessThan(0.01)
          expect.soft(kink, `${ray}: no step or kink`).toBeLessThan(0.012)
        }
      })
    })
  }
}
