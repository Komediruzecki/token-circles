import { expect } from '@playwright/test'
import { fanSettled, orbitAdd } from './orbit-add-helpers'
import type { BrowserContext, Page } from '@playwright/test'

/**
 * Measuring what sits behind the open add fan on the pixels the browser draws: the screenshots are
 * decoded in a blank page of the same browser, and each measure runs there on them.
 */

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
export interface TextBox extends Box {
  text: string
}
interface Shot {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** A screenshot of the viewport once two in a row come out the same. */
export async function steadyShot(page: Page, scale: 'css' | 'device' = 'device'): Promise<Buffer> {
  let last = await page.screenshot({ animations: 'disabled', caret: 'hide', scale })
  for (let i = 0; i < 5; i++) {
    const next = await page.screenshot({ animations: 'disabled', caret: 'hide', scale })
    if (next.equals(last)) return next
    last = next
  }
  throw new Error('the screen did not hold still for two screenshots in a row')
}

/** Open the fan from the keyboard, so the pointer rests on nothing the shots would catch changing. */
export async function openFan(page: Page) {
  await orbitAdd(page).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menu', { name: 'Add' })).toBeVisible()
  await fanSettled(page)
}

/**
 * Ask for less transparency, as a person can in their system settings: the soft focus gives way
 * to the even dimming alone. Through the browser's own emulation, as Playwright has no option for it.
 */
export async function askForLessTransparency(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  })
  await expect
    .poll(() =>
      page.evaluate(() => window.matchMedia('(prefers-reduced-transparency: reduce)').matches)
    )
    .toBe(true)
}

/**
 * The fan's box: every disc and pill and the button, 8 px round them, in CSS pixels. On a phone it
 * runs on to the right edge, the full width the pills reach.
 */
export function fanBox(page: Page): Promise<Box> {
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

/** The button's centre, in CSS pixels. */
export function buttonCentre(page: Page): Promise<{ x: number; y: number }> {
  return orbitAdd(page).evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
}

/**
 * Every page text box that meets `box` and is drawn, cut to the part inside it and inside every
 * ancestor that clips. Text under a shut dialog (opacity 0), hidden, or scrolled out of its box is
 * not drawn, so it is not counted. The fan's own text is not the page's.
 */
export function textBoxesIn(page: Page, box: Box): Promise<TextBox[]> {
  return page.evaluate((box) => {
    const fan = document.querySelector('[data-test-id="orbit-add-fan"]')
    const button = document.querySelector('[data-test-id="orbit-add-btn"]')
    const found: { text: string; left: number; top: number; right: number; bottom: number }[] = []
    const add = (text: string, r: DOMRect, owner: Element) => {
      if (!owner.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return
      let left = Math.max(r.left, box.left)
      let top = Math.max(r.top, box.top)
      let right = Math.min(r.right, box.right)
      let bottom = Math.min(r.bottom, box.bottom)
      for (let el: Element | null = owner; el; el = el.parentElement) {
        const style = window.getComputedStyle(el)
        const clip = el.getBoundingClientRect()
        if (style.overflowX !== 'visible') {
          left = Math.max(left, clip.left)
          right = Math.min(right, clip.right)
        }
        if (style.overflowY !== 'visible') {
          top = Math.max(top, clip.top)
          bottom = Math.min(bottom, clip.bottom)
        }
      }
      if (right - left < 1 || bottom - top < 1) return
      found.push({ text: text.slice(0, 40), left, top, right, bottom })
    }
    const mine = (node: Node) => fan?.contains(node) === true || button?.contains(node) === true
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? ''
      if (!text || mine(node) || !node.parentElement) continue
      range.selectNodeContents(node)
      for (const r of range.getClientRects()) add(text, r, node.parentElement)
    }
    for (const field of document.querySelectorAll<HTMLInputElement>('input, textarea, select')) {
      if (mine(field) || !field.value) continue
      add(field.value, field.getBoundingClientRect(), field)
    }
    return found
  }, box)
}

/** Page text without its glyphs: everything but the fan and the button. */
export const NO_PAGE_GLYPHS = `
  * { -webkit-text-fill-color: transparent !important; text-shadow: none !important;
      text-decoration-color: transparent !important; caret-color: transparent !important; }
  svg text { fill-opacity: 0 !important; stroke-opacity: 0 !important; }
  [data-test-id="orbit-add-fan"], [data-test-id="orbit-add-fan"] *,
  [data-test-id="orbit-add-btn"], [data-test-id="orbit-add-btn"] * {
    -webkit-text-fill-color: currentcolor !important;
  }`

/** A blank white page with only the dimming and the soft focus drawn on it. */
export const ONLY_THE_BACKDROP = `
  html, body { background: #fff !important; }
  body * { visibility: hidden !important; }
  [data-test-id="orbit-add-scrim"], [data-test-id="orbit-add-soft-focus"] {
    visibility: visible !important;
  }`

/**
 * A page of fine black and white squares, 2 px each, with only the soft focus drawn on it: where
 * it blurs at full strength the squares melt to an even grey, where it is at nothing they stay.
 */
export const ONLY_THE_SOFT_FOCUS_ON_SQUARES = `
  html, body {
    background: repeating-conic-gradient(#000 0% 25%, #fff 0% 50%) 0 0 / 4px 4px !important;
  }
  body * { visibility: hidden !important; }
  [data-test-id="orbit-add-soft-focus"] { visibility: visible !important; }`

/**
 * Run `measure` on the screenshots, decoded in a blank page of the same browser. It runs there,
 * so it uses nothing from this file: it finds the shots, in the order given, in `shots`.
 */
export async function inBlankPage<A, R>(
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

/**
 * How far the second shot strays from the first over `box` (CSS pixels): the largest difference in
 * any colour channel, and the mean over the box's pixels of their largest.
 */
export function pixelDifference({ box, scale }: { box: Box; scale: number }) {
  const [first, second] = (globalThis as unknown as { shots: Shot[] }).shots
  let most = 0
  let sum = 0
  let n = 0
  for (let y = Math.ceil(box.top * scale); y < Math.floor(box.bottom * scale); y++) {
    for (let x = Math.ceil(box.left * scale); x < Math.floor(box.right * scale); x++) {
      const i = (y * first.width + x) * 4
      const d = Math.max(
        Math.abs(first.data[i] - second.data[i]),
        Math.abs(first.data[i + 1] - second.data[i + 1]),
        Math.abs(first.data[i + 2] - second.data[i + 2])
      )
      most = Math.max(most, d)
      sum += d
      n++
    }
  }
  return { most, mean: n ? Math.round((sum / n) * 100) / 100 : 0 }
}

/**
 * For each text box, the strongest contrast between a pixel its glyphs drew and the same pixel
 * without them: away from the screen's edges, and within `edge` CSS px of them, where a blur runs
 * out of page to take in (the screen ends) and so has less to spread a glyph over.
 */
export function inkContrast({
  boxes,
  scale,
  edge,
}: {
  boxes: TextBox[]
  scale: number
  edge: number
}) {
  const [shown, bare] = (globalThis as unknown as { shots: Shot[] }).shots
  const linear = Array.from({ length: 256 }, (_, v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const luminance = (d: Uint8ClampedArray, i: number) =>
    0.2126 * linear[d[i]] + 0.7152 * linear[d[i + 1]] + 0.0722 * linear[d[i + 2]]
  const margin = edge * scale
  const round = (n: number) => Math.round(n * 1000) / 1000
  return boxes.map((box) => {
    let inside = 1
    let atEdge = 1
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
        const contrast = (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
        const nearEdge =
          x < margin || y < margin || x >= shown.width - margin || y >= shown.height - margin
        if (nearEdge) atEdge = Math.max(atEdge, contrast)
        else inside = Math.max(inside, contrast)
      }
    }
    return { text: box.text, inside: round(inside), atEdge: round(atEdge), inked }
  })
}

/**
 * The mean luminance of each region, in each shot: relative luminance (linear light, 0 to 1) and
 * CIE lightness L* (0 to 100) of that mean. Regions are in CSS pixels.
 */
export function meanLuminance({ regions, scale }: { regions: Record<string, Box>; scale: number }) {
  const shots = (globalThis as unknown as { shots: Shot[] }).shots
  const linear = Array.from({ length: 256 }, (_, v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const lightness = (y: number) => (y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (y * 24389) / 27)
  return shots.map((shot) =>
    Object.fromEntries(
      Object.entries(regions).map(([name, box]) => {
        let sum = 0
        let count = 0
        const x1 = Math.min(shot.width, Math.round(box.right * scale))
        const y1 = Math.min(shot.height, Math.round(box.bottom * scale))
        for (let y = Math.round(box.top * scale); y < y1; y++) {
          for (let x = Math.round(box.left * scale); x < x1; x++) {
            const i = (y * shot.width + x) * 4
            const d = shot.data
            sum += 0.2126 * linear[d[i]] + 0.7152 * linear[d[i + 1]] + 0.0722 * linear[d[i + 2]]
            count++
          }
        }
        const mean = sum / count
        return [
          name,
          {
            luminance: Math.round(mean * 100000) / 100000,
            lightness: Math.round(lightness(mean) * 100) / 100,
          },
        ]
      })
    )
  )
}

/**
 * How dense the dimming is on a white page, as (255 - drawn) / (255 - navy) over the channels: on
 * a grid over the whole screen, its least and most, and on the fan's box alone.
 */
export function dimming({ box, navy, scale }: { box: Box; navy: number[]; scale: number }) {
  const [shot] = (globalThis as unknown as { shots: Shot[] }).shots
  const at = (x: number, y: number) => {
    const i = (Math.round(y * scale) * shot.width + Math.round(x * scale)) * 4
    return [0, 1, 2].map((c) => (255 - shot.data[i + c]) / (255 - navy[c]))
  }
  const mean = (v: number[]) => v.reduce((s, n) => s + n, 0) / v.length
  const width = shot.width / scale
  const height = shot.height / scale
  let least = Infinity
  let most = -Infinity
  let boxLeast = Infinity
  let boxMost = -Infinity
  for (let y = 2; y < height - 2; y += 12) {
    for (let x = 2; x < width - 2; x += 12) {
      const d = mean(at(x, y))
      least = Math.min(least, d)
      most = Math.max(most, d)
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
        boxLeast = Math.min(boxLeast, d)
        boxMost = Math.max(boxMost, d)
      }
    }
  }
  const round = (n: number) => Math.round(n * 10000) / 10000
  return {
    least: round(least),
    most: round(most),
    overBox: { least: round(boxLeast), most: round(boxMost) },
  }
}

/**
 * The soft focus's strength along rays from the button's centre, on the page of fine squares: at
 * each point, 1 - (brightest - darkest) / 255 over a 9 px window of the red channel (the squares
 * keep their full range where it is at nothing, and melt to one grey where it is at its strongest).
 * Up, left and towards the box's far corner; also its least over the box on an 8 px grid, away
 * from the screen's edges by `edge` (where the screen ends, a blur has less to take in), and its
 * most in the screen's far corner. In CSS pixels; the shot at `scale`.
 */
export function softFocusStrength({
  centre,
  box,
  scale,
  edge,
}: {
  centre: { x: number; y: number }
  box: Box
  scale: number
  edge: number
}) {
  const [shot] = (globalThis as unknown as { shots: Shot[] }).shots
  const strength = (x: number, y: number) => {
    const cx = Math.round(x * scale)
    const cy = Math.round(y * scale)
    let lo = 255
    let hi = 0
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const px = Math.min(shot.width - 1, Math.max(0, cx + dx))
        const py = Math.min(shot.height - 1, Math.max(0, cy + dy))
        const v = shot.data[(py * shot.width + px) * 4]
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    }
    return 1 - (hi - lo) / 255
  }
  const mean = (v: number[]) => v.reduce((s, n) => s + n, 0) / v.length
  const width = shot.width / scale
  const height = shot.height / scale
  const ray = (dx: number, dy: number) => {
    const length = Math.hypot(dx, dy)
    const [ux, uy] = [dx / length, dy / length]
    const out: number[] = []
    for (let r = 0; ; r++) {
      const x = centre.x + ux * r
      const y = centre.y + uy * r
      if (x < 4 || y < 4 || x >= width - 4 || y >= height - 4) break
      out.push(strength(x, y))
    }
    return out
  }
  // A bend is a change of slope: the second difference over 16 px of the profile averaged over
  // 9 px along the ray. A rise is the strength growing away from the button.
  const h = 16
  const shape = (raw: number[]) => {
    const values = raw.map((_, r) => mean(raw.slice(Math.max(0, r - 4), r + 5)))
    let bend = 0
    let bendAt = 0
    let rise = 0
    for (let r = h; r + h < values.length; r++) {
      const b = Math.abs(values[r + h] - 2 * values[r] + values[r - h])
      if (b > bend) [bend, bendAt] = [b, r]
      rise = Math.max(rise, values[r + h] - values[r - h])
    }
    return { bend, bendAt, rise, end: values.at(-1) ?? 0 }
  }
  const rays = {
    up: ray(0, -1),
    left: ray(-1, 0),
    corner: ray(box.left - centre.x, box.top - centre.y),
  }
  let overBox = 1
  const [x0, x1] = [Math.max(box.left, edge), Math.min(box.right, width - edge)]
  const [y0, y1] = [Math.max(box.top, edge), Math.min(box.bottom, height - edge)]
  for (let y = y0; y <= y1; y += 8) {
    for (let x = x0; x <= x1; x += 8) overBox = Math.min(overBox, strength(x, y))
  }
  const far = Math.max(strength(8, 8), strength(16, 16), strength(8, 24), strength(24, 8))
  const round = (n: number) => Math.round(n * 10000) / 10000
  return {
    overBox: round(overBox),
    far: round(far),
    rays: Object.fromEntries(
      Object.entries(rays).map(([name, values]) => {
        const { bend, bendAt, rise, end } = shape(values)
        return [
          name,
          { bend: round(bend), bendAt, rise: round(rise), end: round(end), length: values.length },
        ]
      })
    ),
  }
}
