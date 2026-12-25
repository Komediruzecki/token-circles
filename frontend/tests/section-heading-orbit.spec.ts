/**
 * The line beside a section heading (OrbitalDivider, shared by every section heading in the app):
 * one continuous arc with a dot resting on it, or none at all, and never on a row of its own. Runs
 * in serverless mode, where the app seeds its demo data on first load, so every heading renders.
 *
 * Ported from circles-layout.spec.ts on the circles part 2 branch to pages that exist on main.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

/** A hash route inside the already-loaded app, without a reload. */
async function go(page: Page, hash: string): Promise<void> {
  await page.evaluate((h) => {
    window.location.hash = h
  }, hash)
}

/**
 * Where a section line's arc is drawn: per screenshot column, the mean row of the pixels that
 * change when the arc is hidden (null where nothing changes), with the dot hidden in both
 * shots. In CSS pixels, a row counted at its middle.
 */
async function arcDrawn(page: Page, orbit: Locator): Promise<(number | null)[]> {
  const dot = orbit.locator('span')
  const hide = (what: Locator, hidden: boolean) =>
    what.evaluateAll((all, h) => {
      for (const e of all) (e as HTMLElement).style.visibility = h ? 'hidden' : ''
    }, hidden)
  await hide(dot, true)
  const shown = (await orbit.screenshot()).toString('base64')
  await hide(orbit.locator('path'), true)
  const bare = (await orbit.screenshot()).toString('base64')
  await hide(orbit.locator('path'), false)
  await hide(dot, false)
  const css = (await orbit.boundingBox())!.width
  return page.evaluate(
    async ({ a, b, css }) => {
      const pixels = async (src: string) => {
        const image = new Image()
        image.src = `data:image/png;base64,${src}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const context = canvas.getContext('2d')!
        context.drawImage(image, 0, 0)
        return context.getImageData(0, 0, image.width, image.height)
      }
      const [x, y] = [await pixels(a), await pixels(b)]
      const scale = x.width / css
      const rows: (number | null)[] = []
      for (let column = 0; column < css; column++) {
        let sum = 0
        let n = 0
        const at = Math.round(column * scale)
        for (let row = 0; row < x.height; row++) {
          const i = (row * x.width + at) * 4
          const d =
            Math.abs(x.data[i] - y.data[i]) +
            Math.abs(x.data[i + 1] - y.data[i + 1]) +
            Math.abs(x.data[i + 2] - y.data[i + 2])
          if (d > 6) {
            sum += row
            n++
          }
        }
        rows.push(n ? (sum / n + 0.5) / scale : null)
      }
      return rows
    },
    { a: shown, b: bare, css }
  )
}

/**
 * Where a divider's label and orbit are once the page has taken its new width, both read in one
 * frame. Right after a resize the styles are the phone's while the rail's margin still stands: the
 * app hears of the new width with the next frame, and a box asked for before it is never drawn.
 */
const boxesAfterResize = (divider: Locator) =>
  divider.evaluate(async (d) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    const orbit = d.querySelector('div[aria-hidden="true"]:has(> svg)')!
    await frame()
    await frame()
    orbit.scrollIntoView({ block: 'center' })
    await frame()
    const boxOf = (el: Element) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { x, y, width, height }
    }
    return { head: boxOf(d.querySelector('h2')!), box: boxOf(orbit) }
  })

/**
 * A section line at 1280, 390, 360 and 320: on its label's row and to its right every time, and
 * either one continuous arc with the dot on it ("arc") or nothing at all, dot included ("none").
 */
async function orbitAtEachWidth(page: Page, divider: Locator): Promise<string[]> {
  const orbit = divider.locator('div[aria-hidden="true"]:has(> svg)')
  await orbit.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  // Drawn in as it would be: the line draws once it is on screen and its page has settled, and a
  // spark runs along it into the dot. The spark runs again now and then, which reduced motion
  // stops, so that none crosses the pictures below.
  await expect(orbit).toHaveAttribute('data-state', 'shown', { timeout: 10_000 })
  await expect.poll(() => orbit.evaluate((o) => o.getAnimations({ subtree: true }).length)).toBe(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const drawn: string[] = []
  for (const width of [1280, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const { head, box } = await boxesAfterResize(divider)
    const where = `${width}: label ${JSON.stringify(head)}, orbit ${JSON.stringify(box)}`
    // On the label's row, to its right: never a row of its own.
    const middle = (b: { y: number; height: number }) => b.y + b.height / 2
    expect(Math.abs(middle(box) - middle(head)), where).toBeLessThanOrEqual(4)
    expect(box.x, where).toBeGreaterThan(head.x + head.width)
    if (!(await orbit.locator('svg').isVisible())) {
      // Too little room beside the label for an arc: none at all, dot included.
      await expect(orbit.locator('span')).toBeHidden()
      drawn.push(`${width} none`)
      continue
    }
    const rows = await arcDrawn(page, orbit)
    // One stroke: no gap in it between the faded ends.
    let gap = 0
    let widest = 0
    for (const row of rows.slice(Math.ceil(rows.length * 0.15), Math.floor(rows.length * 0.85))) {
      gap = row === null ? gap + 1 : 0
      widest = Math.max(widest, gap)
    }
    expect(widest, `${where}: the widest gap in the arc`).toBeLessThanOrEqual(1)
    // The dot is on the line: its middle, within a pixel and a half.
    const dot = (await orbit.locator('span').boundingBox())!
    const column = Math.round(dot.x + dot.width / 2 - box.x)
    const row = rows[column]
    expect(row, `${where}: the line under the dot at ${column}`).not.toBeNull()
    expect(
      Math.abs(row! - (dot.y + dot.height / 2 - box.y)),
      `${where}: the dot's middle at ${column}`
    ).toBeLessThanOrEqual(1.5)
    drawn.push(`${width} arc`)
  }
  return drawn
}

test.describe('The line beside a section heading', () => {
  test.beforeEach(() => {
    test.setTimeout(120_000)
  })

  test('one arc with its dot on it, or none, never a row of its own, at 1280 to 320 @smoke', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 844 })
    await gotoServerless(page, 'tags', 'page-tags')
    // A short heading leaves room for the arc at every width, down to 320.
    const yourTags = page.locator('#tags-sec-list')
    await expect(yourTags.locator('h2')).toHaveText('Your tags', { timeout: 30_000 })
    expect(await orbitAtEachWidth(page, yourTags)).toEqual([
      '1280 arc',
      '390 arc',
      '360 arc',
      '320 arc',
    ])
  })

  test("every section heading's line on a phone: beside its label or left out, never a row of its own @smoke", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 844 })
    await gotoServerless(page, 'tags', 'page-tags')
    const seen: string[] = []
    const look = async (where: string) => {
      const placed = await page.evaluate(() =>
        // The section line: the only SVG drawn with this box, stretched to its track.
        [...document.querySelectorAll('svg[viewBox="0 0 1000 24"][preserveAspectRatio="none"]')]
          .map((svg) => {
            const orbit = svg.parentElement as HTMLElement
            // The Dashboard's month line, which stays in the document, has no heading.
            const label = orbit.parentElement?.querySelector('h2')
            if (!label) return undefined
            const l = label.getBoundingClientRect()
            const o = orbit.getBoundingClientRect()
            return {
              label: label.textContent,
              shown: l.width > 0,
              arc: o.width > 0 && getComputedStyle(svg).display !== 'none',
              beside: Math.abs(o.top + o.height / 2 - (l.top + l.height / 2)) <= 4,
            }
          })
          .filter((one) => one?.shown)
          .map((one) => one!)
      )
      expect(placed.length, where).toBeGreaterThan(0)
      for (const one of placed) {
        if (one.arc) expect(one.beside, `${where}: ${one.label}`).toBe(true)
        seen.push(`${one.arc ? 'arc' : 'none'} ${where}: ${one.label}`)
      }
    }
    // Each page waits for its last heading.
    const pages = [
      { hash: 'tags', last: 'Your tags' },
      { hash: 'housing', last: 'Subscription tracker' },
    ]
    for (const width of [360, 320]) {
      await page.setViewportSize({ width, height: 844 })
      for (const { hash, last } of pages) {
        await go(page, hash)
        const heading = page.locator('h2', { hasText: last }).locator('visible=true')
        await expect(heading).toHaveCount(1, { timeout: 30_000 })
        await look(`${hash} at ${width}`)
        // A longer name, as a translation has one, leaves no room for an arc.
        const drawn = (await heading.elementHandle())!
        await drawn.evaluate((el) => (el.textContent = 'Praćenje pretplata i računa'))
        await look(`${hash} at ${width}, a longer name`)
        // The app may show the same heading again when it comes back to the page.
        await drawn.evaluate((el, name) => (el.textContent = name), last)
      }
    }
    // Both happen: arcs beside their labels, and headings with no room left for one.
    expect(seen.some((one) => one.startsWith('arc'))).toBe(true)
    expect(seen.some((one) => one.startsWith('none'))).toBe(true)
  })
})
