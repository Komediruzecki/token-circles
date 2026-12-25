import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import type { Locator, Page } from '@playwright/test'

/**
 * The Orbit rail of the redesign.
 *
 * Runs signed in as the fixture account (the saved storageState).
 *
 * The page lists below are the design, written out rather than imported, so the
 * rail is checked against the design and not against itself.
 */

type Theme = 'light' | 'dark'

const EVERYDAY = ['dashboard', 'transactions', 'categories', 'accounts', 'bills', 'progress']
const GROUPS = [
  { id: 'planning', label: 'Planning', pages: ['budgets', 'goals', 'loans', 'retirement'] },
  {
    id: 'calculators',
    label: 'Calculators',
    pages: ['grossNet', 'compound', 'emergency', 'rentBuy', 'carCosts'],
  },
  { id: 'reports', label: 'Reports', pages: ['analytics', 'portfolio', 'tags'] },
  { id: 'tools', label: 'Tools', pages: ['housing', 'counterparties', 'people', 'import'] },
]

async function openRail(
  page: Page,
  opts: { theme?: Theme; store?: Record<string, string>; hash?: string } = {}
) {
  await page.addInitScript(
    ({ theme, store }) => {
      try {
        // The first document only: a reload keeps what the page itself stored, such as the pin.
        if (sessionStorage.getItem('rail-spec') === '1') return
        sessionStorage.setItem('rail-spec', '1')
        localStorage.removeItem('sidebarPinned')
        localStorage.removeItem('sidebarGroupsOpen')
        localStorage.removeItem('railGroupsOpen')
        if (theme) localStorage.setItem('finance-theme', theme)
        for (const [key, value] of Object.entries(store)) localStorage.setItem(key, value)
      } catch {
        /* a frame without storage */
      }
    },
    { theme: opts.theme ?? null, store: opts.store ?? {} }
  )
  await page.goto(`${E2E_BASE}/#${opts.hash ?? 'dashboard'}`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('profile-dropdown-btn')).toBeVisible({ timeout: 20000 })
}

const shell = (page: Page) => page.getByTestId('app-shell')
const chipOf = (page: Page) => page.getByTestId('profile-dropdown-btn')
const popover = (page: Page) => page.locator('#rail-household')
const ALL_GROUPS_OPEN = JSON.stringify({
  Planning: true,
  Calculators: true,
  Reports: true,
  Tools: true,
})

/**
 * The foot: Settings, Tours and the chip, where each sits and whether a click there reaches it; and
 * whether the list above them scrolls and shows its top hairline.
 */
const footOf = (page: Page) =>
  page.evaluate(() => {
    const rail = document.querySelector('[data-layout]') as HTMLElement
    const scroll = rail.querySelector('nav[aria-label="Main"] > div') as HTMLElement
    const foot = [...scroll.children].filter((e) => e.tagName === 'UL')[2]
    const rows = ['nav-link-settings', 'whats-new-btn', 'profile-dropdown-btn'].map(
      (id) => rail.querySelector(`[data-test-id="${id}"]`) as HTMLElement
    )
    const boxes = rows.map((el) => el.getBoundingClientRect())
    const reached = rows.every((el, i) => {
      const b = boxes[i]
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
    })
    return {
      overflows: scroll.scrollHeight > scroll.clientHeight,
      more: scroll.hasAttribute('data-more'),
      fade: window.getComputedStyle(foot, '::before').opacity,
      fadeHeight: window.getComputedStyle(foot, '::before').height,
      gaps: [boxes[1].top - boxes[0].bottom, boxes[2].top - boxes[1].bottom],
      onScreen: boxes.every((b) => b.top >= 0 && b.bottom <= window.innerHeight),
      reached,
    }
  })
const railBox = (page: Page) => page.locator('[data-test-id="app-shell"] > [data-layout]')
const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main' })
const groupToken = (page: Page, id: string) =>
  page.locator(`button[aria-controls="rail-group-${id}"]`)

async function expectCurrent(page: Page, pageId: string) {
  await expect(page.getByTestId(`nav-link-${pageId}`)).toHaveAttribute('aria-current', 'page')
  await expect.poll(() => new URL(page.url()).hash.split('?')[0]).toBe(`#${pageId}`)
}

/** Waits until nothing in `locator` is still transitioning or animating. */
async function settled(locator: Locator) {
  await expect
    .poll(() =>
      locator.evaluate(
        (el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length
      )
    )
    .toBe(0)
}

// --- Colour: WCAG contrast of computed CSS colours, with alpha composited ---

type Rgba = { r: number; g: number; b: number; a: number }

function parseColour(css: string): Rgba {
  const m = /rgba?\(([^)]+)\)/.exec(css)
  if (!m) throw new Error(`not an rgb() colour: ${css}`)
  const [r, g, b, a = 1] = m[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number)
  return { r, g, b, a }
}

function over(fg: Rgba, bg: Rgba): Rgba {
  const a = fg.a + bg.a * (1 - fg.a)
  const mix = (k: 'r' | 'g' | 'b') => (fg[k] * fg.a + bg[k] * bg.a * (1 - fg.a)) / (a || 1)
  return { r: mix('r'), g: mix('g'), b: mix('b'), a }
}

function contrast(x: Rgba, y: Rgba): number {
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const lum = (c: Rgba) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
  const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p)
  return (hi + 0.05) / (lo + 0.05)
}

/** The colour a custom property resolves to inside the rail. */
const resolveVar = (page: Page, name: string) =>
  page.evaluate((prop) => {
    const host = document.querySelector('[data-layout]') ?? document.body
    const probe = document.createElement('i')
    probe.style.color = `var(${prop})`
    host.append(probe)
    const colour = window.getComputedStyle(probe).color
    probe.remove()
    return colour
  }, name)

/**
 * The commonest colour inside a disc as it is drawn on screen, clear of its edge: what a person
 * sees as the disc's fill, whatever layers paint it. The screenshot is decoded in a blank page of
 * its own, so the app's page is not touched.
 */
async function screenFill(page: Page, disc: Locator): Promise<Rgba> {
  const box = await disc.boundingBox()
  if (!box) throw new Error('the disc is not on screen')
  const png = await page.screenshot({ clip: box, animations: 'disabled', scale: 'css' })
  const decoder = await page.context().newPage()
  try {
    return await decoder.evaluate(async (b64) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const canvas = new OffscreenCanvas(img.width, img.height)
      const g = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D
      g.drawImage(img, 0, 0)
      const { data, width, height } = g.getImageData(0, 0, img.width, img.height)
      const counts = new Map<string, number>()
      const reach = width / 2 - 3
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2) > reach) continue
          const k = (y * width + x) * 4
          const key = `${data[k]},${data[k + 1]},${data[k + 2]}`
          counts.set(key, (counts.get(key) ?? 0) + 1)
        }
      }
      const top = [...counts.entries()].sort((p, q) => q[1] - p[1])[0][0]
      const [r, gr, b] = top.split(',').map(Number)
      return { r, g: gr, b, a: 1 }
    }, png.toString('base64'))
  } finally {
    await decoder.close()
  }
}

const lit = (token: Locator) => token.locator('[class*="_lit_"]')

/** Whether a token's lit layer is drawn: its circle clip reveals the whole disc. */
const isLit = (token: Locator) =>
  lit(token).evaluate((el) => /^circle\(100% at /.test(window.getComputedStyle(el).clipPath))

/**
 * The rendered stroke of every glyph of the rail's set on screen (a 24 unit frame), with where it
 * is: the set draws a 1.6 stroke, so the stroke on screen follows the size it is drawn at.
 */
const glyphStrokes = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<SVGSVGElement>(
        '[data-layout] svg[viewBox="0 0 24 24"], #rail-household svg[viewBox="0 0 24 24"]'
      ),
    ]
      .filter((svg) => {
        const box = svg.getBoundingClientRect()
        return box.width > 0 && svg.checkVisibility({ visibilityProperty: true })
      })
      .map((svg) => {
        const owner = svg.closest('a, button')
        const where =
          owner?.getAttribute('data-test-id') ??
          owner?.getAttribute('aria-controls') ??
          owner?.getAttribute('aria-label') ??
          owner?.textContent?.trim() ??
          '?'
        const px =
          (Number(svg.getAttribute('stroke-width')) * svg.getBoundingClientRect().width) / 24
        return { where, px: Math.round(px * 100) / 100 }
      })
  )

/** Two lengths on screen that should be one, within half a pixel. */
function near(got: number, want: number, what: string, within = 0.5) {
  expect(Math.abs(got - want), `${what}: ${got} against ${want}`).toBeLessThanOrEqual(within)
}

/** Where the first letter of an element's text sits on screen, whatever box holds it. */
const textStart = (el: Locator) =>
  el.evaluate((node) => {
    const r = document.createRange()
    r.selectNodeContents(node)
    return r.getBoundingClientRect().left
  })

const discOf = (token: Locator) => token.locator('[class*="_disc_"]')

/**
 * Each group's satellites: clear of the focus ring the token shows (its disc's radius, the
 * outline's offset and its width) and inside the rail. Layout rounds to 1/64 px.
 */
async function expectSatellitesClear(page: Page) {
  // A key press first, so a focused token shows the ring a keyboard user sees.
  await page.keyboard.press('Tab')
  for (const { id } of GROUPS) {
    const token = groupToken(page, id)
    await token.focus()
    const m = await token.evaluate((el) => {
      const d = el.querySelector('[class*="_disc_"]') as HTMLElement
      const cs = window.getComputedStyle(d)
      const db = d.getBoundingClientRect()
      const reach = db.width / 2 + parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth)
      const rail = (el.closest('[data-layout]') as HTMLElement).getBoundingClientRect()
      return {
        ring: cs.outlineStyle,
        sats: [...el.querySelectorAll('[data-sat]')].map((s) => {
          const b = s.getBoundingClientRect()
          const off = Math.hypot(
            b.x + b.width / 2 - (db.x + db.width / 2),
            b.y + b.height / 2 - (db.y + db.height / 2)
          )
          return {
            clear: off - b.width / 2 - reach,
            inside: Math.min(rail.right - b.right, b.left - rail.left),
          }
        }),
      }
    })
    expect(m.ring, id).toBe('solid')
    expect(m.sats.length, id).toBeGreaterThan(0)
    for (const s of m.sats) {
      expect(s.clear, `${id}: a satellite's distance from the focus ring`).toBeGreaterThanOrEqual(
        1.5
      )
      expect(s.inside, `${id}: a satellite's distance from the rail's edge`).toBeGreaterThanOrEqual(
        4
      )
    }
  }
}

/**
 * The groups' satellites, centre to centre: inside each group, and from one group's last to the
 * next group's first; and the closest two dots anywhere, edge to edge.
 */
const satelliteSpacing = (page: Page) =>
  page.evaluate(() => {
    const groups = [
      ...document.querySelectorAll('nav[aria-label="Main"] button[aria-controls^="rail-group-"]'),
    ].map((b) =>
      [...b.querySelectorAll('[data-sat]')].map((s) => {
        const q = s.getBoundingClientRect()
        return { x: q.x + q.width / 2, y: q.y + q.height / 2, size: q.width }
      })
    )
    const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.hypot(a.x - b.x, a.y - b.y)
    const inside = groups.map((dots) => dots.slice(1).map((d, i) => dist(d, dots[i])))
    const pairs = groups.slice(1).map((dots, i) => ({
      between: dist(groups[i][groups[i].length - 1], dots[0]),
      inside: Math.max(...inside[i], ...inside[i + 1]),
    }))
    const all = groups.flat()
    let closest = Infinity
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        closest = Math.min(closest, dist(all[i], all[j]) - all[i].size)
      }
    }
    return { pairs, closest }
  })

async function expectGroupsApart(page: Page) {
  const m = await satelliteSpacing(page)
  expect(m.pairs).toHaveLength(GROUPS.length - 1)
  m.pairs.forEach(({ between, inside }, i) => {
    expect(
      between,
      `${GROUPS[i].id} to ${GROUPS[i + 1].id}: ${between} px against ${inside} px inside`
    ).toBeGreaterThanOrEqual(1.6 * inside)
  })
  expect(m.closest, 'the closest two satellites, edge to edge').toBeGreaterThanOrEqual(2)
}

/** Two letters per profile: the first two words' first letters, or a single word's first two. */
function initialsFor(name: string) {
  const words = name.trim().split(/\s+/)
  return words.length > 1
    ? (words[0][0] + words[1][0]).toUpperCase()
    : words[0][0].toUpperCase() + (words[0][1] ?? '')
}

test.describe('the Orbit rail at 1280 x 720', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  test('fits every token without scrolling, and a hover moves nothing on the page @smoke', async ({
    page,
  }) => {
    await openRail(page)
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await expect(railBox(page)).toHaveAttribute('data-layout', 'rail')

    const fit = await page.evaluate(() => {
      const rail = document.querySelector('[data-layout]') as HTMLElement
      const scroll = rail.querySelector('nav[aria-label="Main"] > div') as HTMLElement
      const lists = [...scroll.children].filter((e) => e.tagName === 'UL')
      const tokens = [
        ...rail.querySelectorAll(
          'a[data-test-id^="nav-link-"], button[aria-controls^="rail-group-"], [data-test-id="whats-new-btn"], [data-test-id="profile-dropdown-btn"]'
        ),
      ].filter(
        (t) =>
          t.getBoundingClientRect().width > 0 && window.getComputedStyle(t).visibility !== 'hidden'
      )
      return {
        tokens: tokens.length,
        logo: rail.querySelector('svg') !== null,
        scrollHeight: scroll.scrollHeight,
        clientHeight: scroll.clientHeight,
        lowest: Math.max(...tokens.map((t) => t.getBoundingClientRect().bottom)),
        spare: lists[2].getBoundingClientRect().top - lists[1].getBoundingClientRect().bottom,
      }
    })
    // The logo, six everyday pages, four groups, Settings, Tours and the household chip.
    expect(fit.logo).toBe(true)
    expect(fit.tokens).toBe(13)
    expect(fit.scrollHeight).toBeLessThanOrEqual(fit.clientHeight)
    expect(fit.lowest).toBeLessThanOrEqual(720)
    // Room for one more 40 px token and its gap.
    expect(fit.spare).toBeGreaterThanOrEqual(44)
    // Settings, Tours and the chip one gap apart; nothing to fade when nothing scrolls.
    const foot = await footOf(page)
    expect(foot.gaps).toEqual([4, 4])
    expect(foot.more).toBe(false)
    expect(foot.fade).toBe('0')

    // Where main starts and how wide it is, which is what the rail could move. Its height follows
    // the page's own content, which arrives in stages: Compound Interest grows from 720 to 1643 px
    // about 400 ms after its heading shows, and later still on a slow runner, so it is left out.
    const main = page.locator('main')
    const frame = async () => {
      const box = await main.boundingBox()
      return box && { x: box.x, y: box.y, width: box.width }
    }
    const before = await frame()
    expect(before).toEqual({ x: 76, y: 0, width: 1204 })
    await page.getByTestId('nav-link-transactions').hover()
    // The pill, fully revealed after its 120 ms dwell and 200 ms reveal.
    await expect(page.getByTestId('nav-link-transactions').locator('[class*="_pill_"]')).toHaveCSS(
      'clip-path',
      'inset(0px round 999px)'
    )
    expect(await frame()).toEqual(before)
    await groupToken(page, 'planning').hover()
    await expect(groupToken(page, 'planning')).toHaveAttribute('aria-expanded', 'true')
    await settled(page.locator('#rail-group-planning'))
    expect(await frame()).toEqual(before)
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth
      )
    ).toBe(true)
  })

  test('opens every page by mouse, the grouped ones from their flyouts @smoke', async ({
    page,
  }) => {
    await openRail(page)
    for (const id of EVERYDAY) {
      await page.getByTestId(`nav-link-${id}`).click()
      await expectCurrent(page, id)
    }
    for (const group of GROUPS) {
      for (const id of group.pages) {
        await groupToken(page, group.id).click()
        await expect(groupToken(page, group.id)).toHaveAttribute('aria-expanded', 'true')
        await page.locator(`#rail-group-${group.id}`).getByTestId(`nav-link-${id}`).click()
        await expectCurrent(page, id)
        await expect(groupToken(page, group.id)).toHaveAttribute('aria-expanded', 'false')
        await expect(groupToken(page, group.id)).toHaveAttribute('data-current', '')
      }
    }
    await page.getByTestId('nav-link-settings').click()
    await expectCurrent(page, 'settings')
  })

  test('opens every page from the keyboard alone, and arrows in the rail leave the period alone', async ({
    page,
  }) => {
    await openRail(page)
    const label = page.getByTestId('dashboard-container').getByTestId('period-label')
    await expect(label).toBeVisible()
    const month = await label.textContent()

    // Tab into the rail from the top of the document.
    await page.evaluate(() => {
      ;(document.activeElement as HTMLElement | null)?.blur()
    })
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Tab')
      if (
        await page.getByTestId('nav-link-dashboard').evaluate((el) => el === document.activeElement)
      )
        break
    }
    await expect(page.getByTestId('nav-link-dashboard')).toBeFocused()

    // Left and Right on a token, and inside a group, never step the period.
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowLeft')
    const planning = groupToken(page, 'planning')
    await planning.focus()
    await page.keyboard.press('ArrowRight')
    await expect(planning).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByTestId('nav-link-budgets')).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(page.getByTestId('nav-link-retirement')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByTestId('nav-link-budgets')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(planning).toHaveAttribute('aria-expanded', 'false')
    await expect(planning).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Escape')
    await expect(planning).toHaveAttribute('aria-expanded', 'false')
    await expect(planning).toBeFocused()
    expect(await label.textContent()).toBe(month)
    // The same key outside the rail does step it, so the check above can fail.
    await page.getByTestId('dashboard-container').getByTestId('period-prev').focus()
    await page.keyboard.press('ArrowRight')
    await expect(label).not.toHaveText(month ?? '')

    // Every page, by Tab, Enter and the arrows.
    await page.getByTestId('nav-link-dashboard').focus()
    for (const [i, id] of EVERYDAY.entries()) {
      if (i > 0) await page.keyboard.press('Tab')
      await expect(page.getByTestId(`nav-link-${id}`)).toBeFocused()
      await page.keyboard.press('Enter')
      await expectCurrent(page, id)
    }
    for (const group of GROUPS) {
      await page.keyboard.press('Tab')
      await expect(groupToken(page, group.id)).toBeFocused()
      for (const [i, id] of group.pages.entries()) {
        await page.keyboard.press('Enter')
        await expect(page.getByTestId(`nav-link-${group.pages[0]}`)).toBeFocused()
        for (let step = 0; step < i; step++) await page.keyboard.press('ArrowDown')
        await expect(page.getByTestId(`nav-link-${id}`)).toBeFocused()
        await page.keyboard.press('Enter')
        await expectCurrent(page, id)
        // Focus comes back to the group's token, ready for the next one.
        await expect(groupToken(page, group.id)).toBeFocused()
      }
    }
    await page.keyboard.press('Tab')
    await expect(page.getByTestId('nav-link-settings')).toBeFocused()
    await page.keyboard.press('Enter')
    await expectCurrent(page, 'settings')
  })

  test('gives focus back to the group when the pointer closes a flyout that holds it', async ({
    page,
  }) => {
    await openRail(page)
    const planning = groupToken(page, 'planning')
    const calculators = groupToken(page, 'calculators')
    const budgets = page.getByTestId('nav-link-budgets')

    // The pointer opens the flyout, Tab moves in, and the pointer wanders off the rail.
    await page.mouse.move(900, 400)
    await planning.focus()
    await planning.hover()
    await expect(planning).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Tab')
    await expect(budgets).toBeFocused()
    await page.mouse.move(900, 400, { steps: 4 })
    await expect(planning).toHaveAttribute('aria-expanded', 'false')
    await expect(planning).toBeFocused()

    // The keyboard opens it and moves in; the pointer comes to rest on the next group.
    await page.keyboard.press('Enter')
    await expect(budgets).toBeFocused()
    await page.mouse.move(960, 460, { steps: 5 })
    await expect(planning).toHaveAttribute('aria-expanded', 'true')
    await calculators.hover()
    await expect(calculators).toHaveAttribute('aria-expanded', 'true')
    await expect(planning).toHaveAttribute('aria-expanded', 'false')
    await expect(planning).toBeFocused()
    // Its name stays shut beside the flyout the pointer opened, and its satellites stay.
    await settled(railBox(page))
    await expect(planning.locator('[class*="_pill_"]')).toHaveCSS('opacity', '0')
    await expect(planning.locator('[data-sat]').first()).toHaveCSS('opacity', '1')

    // A press on a control that takes focus leaves it there.
    await page.mouse.move(900, 400)
    await expect(calculators).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('Enter')
    await expect(budgets).toBeFocused()
    const prev = page.getByTestId('dashboard-container').getByTestId('period-prev')
    await prev.click()
    await expect(planning).toHaveAttribute('aria-expanded', 'false')
    await expect(prev).toBeFocused()
  })

  test('gives focus to the group when the layout changes under the list that holds it', async ({
    page,
  }) => {
    await openRail(page)
    const planning = groupToken(page, 'planning')
    const budgets = page.getByTestId('nav-link-budgets')

    // The flyout holds focus and the window widens: the open rail's list takes the flyout's place.
    await planning.focus()
    await page.keyboard.press('Enter')
    await expect(budgets).toBeFocused()
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    await expect(planning).toBeFocused()

    // The open rail's list holds it and the window narrows: the flyout takes the list's place.
    await page.keyboard.press('ArrowRight')
    await expect(budgets).toBeFocused()
    await page.setViewportSize({ width: 1280, height: 720 })
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await expect(planning).toBeFocused()

    // Another tab pins the rail while the flyout holds focus.
    await page.keyboard.press('Enter')
    await expect(budgets).toBeFocused()
    await page.evaluate(() => {
      localStorage.setItem('sidebarPinned', '1')
      window.dispatchEvent(new StorageEvent('storage', { key: 'sidebarPinned', newValue: '1' }))
    })
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    await expect(planning).toBeFocused()
  })

  test('open, Enter and Space fold a group in place and keep focus on it; Right moves in', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openRail(page)
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    const planning = groupToken(page, 'planning')
    await planning.focus()
    await expect(planning).toHaveAttribute('aria-expanded', 'false')
    await page.keyboard.press('Enter')
    await expect(planning).toHaveAttribute('aria-expanded', 'true')
    await expect(planning).toBeFocused()
    await page.keyboard.press('Space')
    await expect(planning).toHaveAttribute('aria-expanded', 'false')
    await expect(planning).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(planning).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByTestId('nav-link-budgets')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(planning).toBeFocused()
    // The rail keeps its groups under a key of its own; the old sidebar's stays untouched.
    expect(await page.evaluate(() => localStorage.getItem('railGroupsOpen'))).not.toBeNull()
    expect(await page.evaluate(() => localStorage.getItem('sidebarGroupsOpen'))).toBeNull()
  })

  test('keeps the pin across a reload, and lets the width decide without it', async ({ page }) => {
    await openRail(page)
    // The pin's name says what a press does next.
    const pin = page.getByRole('button', { name: 'Keep the sidebar open' })
    const unpin = page.getByRole('button', { name: 'Collapse the sidebar' })
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await expect(page.locator('main')).toHaveCSS('margin-left', '76px')
    await expect(unpin).toHaveCount(0)
    await pin.click()
    await expect(unpin).toHaveAttribute('title', 'Collapse the sidebar')
    await expect(pin).toHaveCount(0)
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    await expect(page.locator('main')).toHaveCSS('margin-left', '248px')
    await page.reload()
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    expect(await page.evaluate(() => localStorage.getItem('sidebarPinned'))).toBe('1')
    await unpin.click()
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await page.reload()
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    expect(await page.evaluate(() => localStorage.getItem('sidebarPinned'))).toBe('0')

    // No key: the width decides.
    await page.evaluate(() => {
      localStorage.removeItem('sidebarPinned')
    })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.reload()
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    await page.setViewportSize({ width: 1280, height: 720 })
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await page.setViewportSize({ width: 1024, height: 768 })
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await page.setViewportSize({ width: 900, height: 1000 })
    await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
    await expect(page.locator('main')).toHaveCSS('margin-left', '96px')
    // A phone's width makes the rail its drawer, shut, and gives the page the whole width.
    await page.setViewportSize({ width: 700, height: 900 })
    await expect(shell(page)).toHaveAttribute('data-rail', 'drawer')
    await expect(railBox(page)).toHaveAttribute('data-drawer', 'shut')
    await expect(page.locator('main')).toHaveCSS('margin-left', '0px')
    await expect(page.getByRole('button', { name: 'Toggle sidebar' })).toBeVisible()
  })

  test('opens the profile popover from the chip: beside the rail, focus inside, Escape back to the chip', async ({
    page,
  }) => {
    await openRail(page)
    const chip = chipOf(page)
    const menu = popover(page)
    // Rendered only while open.
    await expect(menu).toHaveCount(0)
    await expect(chip).toHaveAttribute('aria-haspopup', 'dialog')
    await chip.click()
    await expect(menu).toBeVisible()
    await expect(menu).toHaveAttribute('role', 'dialog')
    await expect(menu).toHaveAttribute('aria-label', 'Profiles')
    await expect(chip).toHaveAttribute('aria-expanded', 'true')
    // Focus moves in, onto the first checkbox; a mouse opened it, so no ring shows.
    await expect(menu.locator('[data-profile-id] input').first()).toBeFocused()
    expect(await menu.locator(':focus-visible').count()).toBe(0)
    expect(await menu.locator('[data-profile-id]').count()).toBeGreaterThan(0)
    await expect(menu.getByTestId('profile-create-item')).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Manage Account' })).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Logout' })).toBeVisible()
    // 292 px wide, 8 px off the rail, inside the window, its foot level with the chip's, once it
    // has finished rising into place.
    await settled(menu)
    const box = await menu.boundingBox()
    const chipBox = await chip.boundingBox()
    expect(box).not.toBeNull()
    if (box && chipBox) {
      expect(box.width).toBe(292)
      expect(box.x).toBe(84)
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(Math.abs(box.y + box.height - (chipBox.y + chipBox.height))).toBeLessThanOrEqual(1)
    }
    // The chip's own pill stays shut while the popover is open: nothing shows from under it.
    await chip.hover()
    await expect(chip.locator('[class*="_pill_"]')).toHaveCSS('opacity', '0')
    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(chip).toBeFocused()
    // A click outside closes it too.
    await chip.click()
    await expect(menu).toBeVisible()
    await page.mouse.click(900, 30)
    await expect(menu).toHaveCount(0)
  })

  test('shows no focus ring after a mouse click on a profile checkbox, and one after Tab', async ({
    page,
  }) => {
    await openRail(page)
    await chipOf(page).click()
    const boxes = popover(page).locator('[data-profile-id] input')
    const ringed = popover(page).locator('label:has(input:focus-visible)')
    await boxes.first().click()
    await expect(boxes.first()).toBeFocused()
    await expect(ringed).toHaveCount(0)
    expect(await popover(page).locator(':focus-visible').count()).toBe(0)
    // Put the tick back, then walk to the next checkbox from the keyboard: its name, then it.
    await boxes.first().click()
    if ((await boxes.count()) > 1) {
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      await expect(boxes.nth(1)).toBeFocused()
    } else {
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
    }
    await expect(ringed).toHaveCount(1)
    await expect(ringed).toHaveCSS('outline-style', 'solid')
    await expect(ringed).toHaveCSS('outline-width', '2px')
  })

  test('keeps the open popover beside the rail when another tab pins the rail open, and back', async ({
    context,
    page,
  }) => {
    await openRail(page)
    const chip = chipOf(page)
    const menu = popover(page)
    await chip.click()
    await expect(menu).toBeVisible()
    await settled(menu)
    // 8 px off the rail, its foot level with the chip's.
    const beside = async () => {
      const [box, rail, chipBox] = await Promise.all([
        menu.boundingBox(),
        railBox(page).boundingBox(),
        chip.boundingBox(),
      ])
      if (!box || !rail || !chipBox) return null
      return {
        gap: Math.round(box.x - (rail.x + rail.width)),
        level: Math.abs(box.y + box.height - (chipBox.y + chipBox.height)) <= 1,
      }
    }
    expect(await beside()).toEqual({ gap: 8, level: true })

    // Another tab of the app in the same browser: the choice reaches this one through storage.
    const other = await context.newPage()
    await other.goto(page.url(), { waitUntil: 'domcontentloaded' })
    await expect(chipOf(other)).toBeVisible({ timeout: 20000 })
    await other.getByRole('button', { name: 'Keep the sidebar open' }).click()
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    await expect(menu).toBeVisible()
    await settled(railBox(page))
    await expect.poll(beside).toEqual({ gap: 8, level: true })

    await other.getByRole('button', { name: 'Collapse the sidebar' }).click()
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await settled(railBox(page))
    await expect.poll(beside).toEqual({ gap: 8, level: true })
    await other.close()
  })

  for (const theme of ['dark', 'light'] as const) {
    test(`${theme}: the popover is a rail surface, and its words, boxes and marker read on it`, async ({
      page,
    }) => {
      await openRail(page, { theme })
      await chipOf(page).click()
      const menu = popover(page)
      await expect(menu).toBeVisible()
      const raise = await resolveVar(page, '--sidebar-raise')
      const edge = await resolveVar(page, '--sidebar-edge')
      const hover = await resolveVar(page, '--sidebar-hover')
      const read = await menu.evaluate((pop) => {
        const cs = (el: Element, pseudo?: string) => window.getComputedStyle(el, pseudo)
        const one = (sel: string) => pop.querySelector(sel) as Element
        const ring = (el: Element | null) =>
          el ? (/rgba?\([^)]+\)/.exec(cs(el).boxShadow)?.[0] ?? null) : null
        const checked = pop.querySelector('[data-profile-id] input:checked + i')
        return {
          ground: cs(pop).backgroundColor,
          border: cs(pop).borderTopColor,
          title: cs(one('[class*="_pop-title_"]')).color,
          count: cs(one('[class*="_pop-count_"]')).color,
          name: cs(one('[data-profile-id] button')).color,
          marker: cs(one('[class*="_pop-tag_"]')).color,
          action: cs(one('[data-test-id="profile-create-item"]')).color,
          box: ring(pop.querySelector('[data-profile-id] input:not(:checked) + i')),
          fill: checked ? cs(checked).backgroundColor : null,
          tick: checked ? cs(checked, '::after').borderRightColor : null,
        }
      })
      expect(read.ground).toBe(raise)
      expect(read.border).toBe(edge)
      const ground = parseColour(read.ground)
      const hovered = over(parseColour(hover), ground)
      const on = (ink: string, under: Rgba = ground) =>
        contrast(over(parseColour(ink), under), under)
      for (const [what, ink] of [
        ['title', read.title],
        ['count', read.count],
        ['name', read.name],
        ['primary marker', read.marker],
        ['action', read.action],
      ] as const) {
        expect(on(ink), `${what} on the raise`).toBeGreaterThanOrEqual(4.5)
        expect(on(ink, hovered), `${what} on a hovered row`).toBeGreaterThanOrEqual(4.5)
      }
      if (read.box) expect(on(read.box), 'an empty checkbox').toBeGreaterThanOrEqual(3)
      if (read.fill && read.tick) {
        expect(on(read.fill), 'a ticked checkbox').toBeGreaterThanOrEqual(3)
        expect(
          contrast(parseColour(read.tick), parseColour(read.fill)),
          'its tick'
        ).toBeGreaterThanOrEqual(3)
      }
    })
  }

  test('keeps Settings, Tours and the chip in reach while the list scrolls, and marks the edge with a hairline only then', async ({
    page,
  }) => {
    // Pinned open at 1280 x 720 with every group unfolded: the list is taller than its box.
    await openRail(page, { store: { sidebarPinned: '1', railGroupsOpen: ALL_GROUPS_OPEN } })
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    const top = await footOf(page)
    expect(top.overflows).toBe(true)
    expect(top.more).toBe(true)
    expect(top.fade).toBe('1')
    // A 1 px hairline at the foot's top edge so no row above it looks dimmed.
    expect(top.fadeHeight).toBe('1px')
    expect(top.onScreen).toBe(true)
    expect(top.reached).toBe(true)
    expect(top.gaps).toEqual([2, 2])
    await page.evaluate(() => {
      const list = document.querySelector('nav[aria-label="Main"] > div') as HTMLElement
      list.scrollTop = list.scrollHeight
    })
    await expect.poll(async () => (await footOf(page)).more).toBe(false)
    const end = await footOf(page)
    expect(end.fade).toBe('0')
    expect(end.onScreen).toBe(true)
    expect(end.reached).toBe(true)
    // The keyboard still meets the list first, then the foot.
    await page.getByTestId('nav-link-import').focus()
    await page.keyboard.press('Tab')
    await expect(page.getByTestId('nav-link-settings')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.getByTestId('whats-new-btn')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(chipOf(page)).toBeFocused()
  })

  test('brings the row of the page on screen out from under the foot', async ({ page }) => {
    // The same list, taller than its box; Import is its last row, under the foot at first.
    await openRail(page, { store: { sidebarPinned: '1', railGroupsOpen: ALL_GROUPS_OPEN } })
    const clear = (hash: string) =>
      page.evaluate((to) => {
        const list = document.querySelector('nav[aria-label="Main"] > div')!
        const row = list.querySelector(`[data-test-id="nav-link-${to}"]`)!.getBoundingClientRect()
        const foot = list.querySelector('[data-test-id="nav-link-settings"]')!.closest('ul')!
        return {
          underTheTop: row.top >= list.getBoundingClientRect().top,
          overTheFoot: row.bottom <= foot.getBoundingClientRect().top,
        }
      }, hash)
    expect((await clear('import')).overTheFoot, 'covered, before it is the page').toBe(false)
    for (const hash of ['import', 'budgets', 'dashboard']) {
      await page.evaluate((to) => {
        window.location.hash = to
      }, hash)
      await expect(page.getByTestId(`nav-link-${hash}`)).toHaveAttribute('aria-current', 'page')
      await expect
        .poll(() => clear(hash), { message: hash })
        .toEqual({ underTheTop: true, overTheFoot: true })
    }
    // A list scrolled by hand right after a page came on stays where the hand left it.
    const moved = await page.evaluate(async () => {
      const list = document.querySelector('nav[aria-label="Main"] > div')!
      const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
      window.location.hash = 'transactions'
      await wait(60)
      list.scrollTop = list.scrollHeight
      const left = list.scrollTop
      await wait(500)
      return left - list.scrollTop
    })
    expect(moved, 'scrolled back').toBe(0)
  })

  test('unfolds, on the open rail, the group that holds the page, unless a choice is stored', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openRail(page, { hash: 'tags' })
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    await expect(groupToken(page, 'reports')).toHaveAttribute('aria-expanded', 'true')
    for (const id of ['planning', 'calculators', 'tools']) {
      await expect(groupToken(page, id)).toHaveAttribute('aria-expanded', 'false')
    }
    expect(await page.evaluate(() => localStorage.getItem('railGroupsOpen'))).toBeNull()
    // Folded by the user, it stays folded on the next visit, and still shows the page is in it:
    // its token is lit, and the moon sits on its ring, as on a page's own token.
    await groupToken(page, 'reports').click()
    await expect(groupToken(page, 'reports')).toHaveAttribute('aria-expanded', 'false')
    await page.reload()
    await expect(groupToken(page, 'reports')).toHaveAttribute('aria-expanded', 'false')
    await expect(groupToken(page, 'reports')).toHaveAttribute('data-current', '')
    await expect.poll(() => isLit(groupToken(page, 'reports'))).toBe(true)
    const moon = mainNav(page).locator('[class*="_moon_"]')
    await settled(moon)
    const onRing = await page.evaluate(() => {
      const m = document
        .querySelector('nav[aria-label="Main"] [class*="_moon_"]')
        ?.getBoundingClientRect()
      const d = document
        .querySelector('button[aria-controls="rail-group-reports"] [class*="_disc_"]')
        ?.getBoundingClientRect()
      if (!m || !d) return null
      const dx = m.x + m.width / 2 - (d.x + d.width / 2)
      const dy = m.y + m.height / 2 - (d.y + d.height / 2)
      return {
        off: Math.hypot(dx, dy) - (d.width / 2 - 0.75),
        angle: (Math.atan2(dy, dx) * 180) / Math.PI,
      }
    })
    expect(onRing).not.toBeNull()
    expect(Math.abs(onRing!.off)).toBeLessThanOrEqual(1)
    expect(Math.abs(onRing!.angle + 45)).toBeLessThanOrEqual(2)
  })

  for (const theme of ['dark', 'light'] as const) {
    test(`${theme}: the moon is starlight and the only warm colour is the logo's satellite`, async ({
      page,
    }) => {
      await openRail(page, { theme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      const starlight = await resolveVar(page, '--sidebar-active-text')
      const warm = await resolveVar(page, '--accent-warm')
      expect(warm).not.toBe(starlight)

      const moon = mainNav(page).locator('[class*="_moon_"]')
      await expect(moon).toBeVisible()
      await settled(moon)
      const placed = await page.evaluate(() => {
        const m = document.querySelector('nav[aria-label="Main"] [class*="_moon_"]') as HTMLElement
        const d = document
          .querySelector('[data-test-id="nav-link-dashboard"] [class*="_disc_"]')
          ?.getBoundingClientRect()
        const b = m.getBoundingClientRect()
        if (!d) return null
        const dx = b.x + b.width / 2 - (d.x + d.width / 2)
        const dy = b.y + b.height / 2 - (d.y + d.height / 2)
        return {
          size: [Math.round(b.width), Math.round(b.height)],
          colour: window.getComputedStyle(m).backgroundColor,
          radius: Math.hypot(dx, dy),
          disc: d.width / 2,
          angle: (Math.atan2(dy, dx) * 180) / Math.PI,
        }
      })
      expect(placed).not.toBeNull()
      if (placed) {
        expect(placed.size).toEqual([6, 6])
        expect(placed.colour).toBe(starlight)
        // On the ring of the current page's token, up and to the right.
        expect(Math.abs(placed.radius - (placed.disc - 0.75))).toBeLessThanOrEqual(1)
        expect(Math.abs(placed.angle + 45)).toBeLessThanOrEqual(2)
      }

      const hits = await page.evaluate((rgb) => {
        // '(240, 168, 96' matches the colour with or without an alpha.
        const key = rgb.replace(/^rgba?\(/, '(').replace(/\)$/, '')
        const rail = document.querySelector('[data-layout]') as HTMLElement
        const logo = rail.querySelector('svg')
        const props = [
          'color',
          'background-color',
          'border-top-color',
          'border-right-color',
          'border-bottom-color',
          'border-left-color',
          'outline-color',
          'fill',
          'stroke',
          'box-shadow',
        ]
        const found: Array<{ inNav: boolean; inLogo: boolean; tag: string; prop: string }> = []
        for (const el of [rail, ...rail.querySelectorAll('*')]) {
          for (const pseudo of [null, '::before', '::after']) {
            const cs = window.getComputedStyle(el, pseudo)
            if (pseudo && cs.content === 'none') continue
            for (const prop of props) {
              if (cs.getPropertyValue(prop).includes(key)) {
                found.push({
                  inNav: el.closest('nav[aria-label="Main"]') !== null,
                  inLogo: logo !== null && logo.contains(el),
                  tag: el.tagName.toLowerCase(),
                  prop,
                })
              }
            }
          }
        }
        return found
      }, warm)
      expect(hits.filter((h) => h.inNav)).toEqual([])
      expect(hits.filter((h) => !h.inLogo)).toEqual([])
      expect(hits.length).toBeGreaterThan(0) // the satellite itself, so the scan can see warm
    })

    test(`${theme}: rings, satellites, the arc flyout and the group names`, async ({ page }) => {
      await openRail(page, { theme })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      const railBg = parseColour(
        await railBox(page).evaluate((el) => window.getComputedStyle(el).backgroundColor)
      )

      // Check 4: every token's ring, drawn on its disc, 2:1 or more against the rail.
      const rings = await railBox(page)
        .locator('[class*="_disc_"]')
        .evaluateAll((discs) =>
          discs.map((d) => ({
            ring: window.getComputedStyle(d).boxShadow,
            bg: window.getComputedStyle(d).backgroundColor,
          }))
        )
      // Six everyday pages, four groups, Settings, Tours, and the household chip, drawn as a token.
      expect(rings.length).toBe(13)
      for (const { ring, bg } of rings) {
        const colour = /rgba?\([^)]+\)/.exec(ring)
        expect(colour, ring).not.toBeNull()
        if (!colour) continue
        const disc = over(parseColour(bg), railBg)
        expect(contrast(over(parseColour(colour[0]), disc), railBg)).toBeGreaterThanOrEqual(2)
      }
      // The chip's disc rests as Settings' does, and is never filled with the accent, which marks
      // the page on screen.
      const accent = await resolveVar(page, '--sidebar-accent')
      const fillOf = (token: Locator) =>
        discOf(token).evaluate((d) => window.getComputedStyle(d).backgroundColor)
      const chipFill = await fillOf(chipOf(page))
      expect(chipFill).not.toBe(accent)
      expect(chipFill).toBe(await fillOf(page.getByTestId('nav-link-settings')))

      // Check 5: satellites 3 px or more clear of their disc; Tools with a glyph of its own.
      const sats = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            'nav[aria-label="Main"] button[aria-controls^="rail-group-"]'
          ),
        ].map((b) => {
          const disc = (b.querySelector('[class*="_disc_"]') as HTMLElement).getBoundingClientRect()
          const cx = disc.x + disc.width / 2
          const cy = disc.y + disc.height / 2
          const gaps = [...b.querySelectorAll('[data-sat]')].map((s) => {
            const q = s.getBoundingClientRect()
            return (
              Math.hypot(q.x + q.width / 2 - cx, q.y + q.height / 2 - cy) -
              disc.width / 2 -
              q.width / 2
            )
          })
          return {
            label: b.textContent?.trim(),
            gaps,
            glyph: b.querySelector('svg')?.innerHTML ?? '',
          }
        })
      )
      expect(sats.map((s) => s.label)).toEqual(GROUPS.map((g) => g.label))
      for (const s of sats) {
        expect(s.gaps.length).toBeGreaterThan(0)
        for (const gap of s.gaps) expect(gap).toBeGreaterThanOrEqual(3)
      }
      expect(new Set(sats.map((s) => s.glyph)).size).toBe(4)
      expect(sats[3].glyph).toMatch(/<(path|rect|line|polyline|polygon)\b/)

      // Check 10: no group carries the name of one of its pages.
      for (const group of GROUPS) {
        const names = await page
          .locator(`#rail-group-${group.id} a`)
          .evaluateAll((links) => links.map((a) => a.textContent?.trim().toLowerCase()))
        expect(names).toHaveLength(group.pages.length)
        expect(names).not.toContain(group.label.toLowerCase())
      }

      // Check 3: the arc flyout.
      for (const group of GROUPS) {
        await groupToken(page, group.id).click()
        const fly = page.locator(`#rail-group-${group.id}`)
        await expect(groupToken(page, group.id)).toHaveAttribute('aria-expanded', 'true')
        await settled(fly) // the 280 ms reveal
        const m = await fly.evaluate((el) => {
          const f = el.getBoundingClientRect()
          const svg = el.querySelector('svg') as SVGSVGElement
          const cx = Number(svg.dataset.cx)
          const cy = Number(svg.dataset.cy)
          const r = Number(svg.dataset.r)
          const inside = (x: number) => x - f.x - el.clientLeft
          const textLeft = (node: Node) => {
            const range = document.createRange()
            range.selectNodeContents(node)
            return inside(range.getBoundingClientRect().x)
          }
          const rows = [...el.querySelectorAll('a')].map((a) => {
            const n = (a.querySelector('[class*="_node_"]') as HTMLElement).getBoundingClientRect()
            const x = inside(n.x + n.width / 2)
            const y = n.y + n.height / 2 - f.y - el.clientTop
            return { offArc: Math.hypot(x - cx, y - cy) - r, left: textLeft(a.lastChild as Node) }
          })
          const caption = el.querySelector('[class*="_caption_"]') as HTMLElement
          const token = document.querySelector(
            `[aria-controls="${el.id}"] [class*="_disc_"]`
          ) as HTMLElement
          return {
            stroke: window.getComputedStyle(el.querySelector('path') as SVGPathElement).stroke,
            surface: window.getComputedStyle(el).backgroundColor,
            rows,
            captionLeft: textLeft(caption),
            ring: window.getComputedStyle(token).boxShadow,
            accent: (() => {
              const probe = document.createElement('i')
              probe.style.color = 'var(--sidebar-accent)'
              el.append(probe)
              const c = window.getComputedStyle(probe).color
              probe.remove()
              return c
            })(),
            top: f.top,
            bottom: f.bottom,
            height: window.innerHeight,
          }
        })
        const surface = over(parseColour(m.surface), railBg)
        expect(contrast(parseColour(m.stroke), surface)).toBeGreaterThanOrEqual(3)
        for (const row of m.rows) expect(Math.abs(row.offArc)).toBeLessThanOrEqual(0.5)
        expect(Math.abs(m.captionLeft - m.rows[0].left)).toBeLessThanOrEqual(1)
        expect(m.ring).toContain(m.accent)
        expect(m.top).toBeGreaterThanOrEqual(0)
        expect(m.bottom).toBeLessThanOrEqual(m.height)
        await page.keyboard.press('Escape')
        await expect(groupToken(page, group.id)).toHaveAttribute('aria-expanded', 'false')
      }
    })
  }

  test('with reduced motion the rail only fades, in 120 ms or less', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openRail(page)
    const longer = () =>
      page.evaluate(() => {
        const rail = document.querySelector('[data-layout]') as HTMLElement
        const seconds = (v: string) => (v.endsWith('ms') ? parseFloat(v) / 1000 : parseFloat(v))
        const found: string[] = []
        for (const el of [rail, ...rail.querySelectorAll('*')]) {
          for (const pseudo of [null, '::before', '::after']) {
            const cs = window.getComputedStyle(el, pseudo)
            const props = cs.transitionProperty.split(',').map((p) => p.trim())
            const durations = cs.transitionDuration.split(',').map((d) => seconds(d.trim()))
            props.forEach((prop, i) => {
              const d = durations[i % durations.length]
              if (d > 0 && !(prop === 'opacity' && d <= 0.12))
                found.push(`${el.tagName.toLowerCase()}${pseudo ?? ''} ${prop} ${d}s`)
            })
            if (cs.animationName !== 'none') {
              const d = Math.max(...cs.animationDuration.split(',').map((v) => seconds(v.trim())))
              if (d > 0) found.push(`${el.tagName.toLowerCase()}${pseudo ?? ''} animation ${d}s`)
            }
          }
        }
        return found
      })
    expect(await longer()).toEqual([])
    await page.getByTestId('nav-link-transactions').hover()
    expect(await longer()).toEqual([])
    await groupToken(page, 'reports').click()
    await expect(groupToken(page, 'reports')).toHaveAttribute('aria-expanded', 'true')
    expect(await longer()).toEqual([])
    // Escape gives the keyboard's focus back to the token, and its name comes out.
    await page.keyboard.press('Escape')
    await expect(groupToken(page, 'reports')).toBeFocused()
    expect(await longer()).toEqual([])
    // The pointer opens another group's flyout, and the name goes back in.
    await groupToken(page, 'calculators').hover()
    await expect(groupToken(page, 'calculators')).toHaveAttribute('aria-expanded', 'true')
    await expect(groupToken(page, 'reports')).toBeFocused()
    expect(await longer()).toEqual([])
    await chipOf(page).click()
    await expect(popover(page)).toBeVisible()
    expect(await longer()).toEqual([])
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Keep the sidebar open' }).click()
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    expect(await longer()).toEqual([])
  })
})

/**
 * How the rail is drawn: the page on screen lit, revealed and hidden by a circle wipe so that it
 * never fades; flyouts, rows and the household on shared edges; and every glyph at one weight.
 */
test.describe('the drawn rail at 1280 x 720', () => {
  test.use({ viewport: { width: 1280, height: 720 } })

  for (const theme of ['dark', 'light'] as const) {
    test(`${theme}: lights the page on screen, an accent disc 3:1 on a resting one, its glyph 4.5:1 on it`, async ({
      page,
    }) => {
      await openRail(page, { theme, hash: 'transactions' })
      const current = page.getByTestId('nav-link-transactions')
      const resting = page.getByTestId('nav-link-categories')
      await expect.poll(() => isLit(current)).toBe(true)
      expect(await isLit(resting)).toBe(false)
      await page.mouse.move(900, 400)
      await settled(railBox(page))
      const litFill = await screenFill(page, discOf(current))
      const restFill = await screenFill(page, discOf(resting))
      const accent = parseColour(await resolveVar(page, '--sidebar-accent'))
      expect(contrast(litFill, accent)).toBeLessThan(1.05)
      expect(contrast(litFill, restFill)).toBeGreaterThanOrEqual(3)
      const ink = parseColour(
        await lit(current).evaluate((el) => window.getComputedStyle(el).color)
      )
      expect(contrast(over(ink, litFill), litFill)).toBeGreaterThanOrEqual(4.5)
      // The moon is starlight, too light to stand on the accent alone: it keeps its dark halo.
      const ground = await resolveVar(page, '--sidebar-bg')
      const halo = await mainNav(page)
        .locator('[class*="_moon_"]')
        .evaluate((el) => window.getComputedStyle(el).boxShadow)
      expect(halo).toContain(ground)
      // A hover leaves the light as it is.
      await current.hover()
      await settled(railBox(page))
      expect(contrast(await screenFill(page, discOf(current)), litFill)).toBeLessThan(1.05)
    })
  }

  test('lights the group that holds the page; a flyout rings its open group, the open layout does not', async ({
    page,
  }) => {
    await openRail(page, { hash: 'tags' })
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await expect.poll(() => isLit(groupToken(page, 'reports'))).toBe(true)
    for (const id of ['planning', 'calculators', 'tools']) {
      expect(await isLit(groupToken(page, id)), id).toBe(false)
    }
    const accent = await resolveVar(page, '--sidebar-accent')
    const ringOf = (id: string) =>
      discOf(groupToken(page, id)).evaluate((el) => window.getComputedStyle(el).boxShadow)
    // With flyouts, the open group wears a ring, which cannot pass for the page on screen.
    await groupToken(page, 'planning').click()
    await expect(groupToken(page, 'planning')).toHaveAttribute('aria-expanded', 'true')
    expect(await ringOf('planning')).toContain(accent)
    expect(await isLit(groupToken(page, 'planning'))).toBe(false)
    await page.keyboard.press('Escape')
    await expect(groupToken(page, 'planning')).toHaveAttribute('aria-expanded', 'false')
    // In the open layout the chevron and the node line say a group is open: no ring.
    await page.getByRole('button', { name: 'Keep the sidebar open' }).click()
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    const reports = groupToken(page, 'reports')
    if ((await reports.getAttribute('aria-expanded')) !== 'true') await reports.click()
    await expect(reports).toHaveAttribute('aria-expanded', 'true')
    expect(await ringOf('reports')).not.toContain(accent)
    await expect.poll(() => isLit(reports)).toBe(true)
    // A page's own row: its token lit, and no ground of its own under the row.
    await page.evaluate(() => {
      window.location.hash = '#bills'
    })
    const bills = page.getByTestId('nav-link-bills')
    await expect.poll(() => isLit(bills)).toBe(true)
    await page.mouse.move(900, 400)
    await expect(bills).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  })

  test('wipes the light from page to page in step with the moon, never fading it', async ({
    page,
  }) => {
    // One move first, so the moon is travelling rather than placed.
    await openRail(page, { hash: 'dashboard' })
    await page.evaluate(() => {
      window.location.hash = '#categories'
    })
    await expectCurrent(page, 'categories')
    const from = page.getByTestId('nav-link-categories')
    const to = page.getByTestId('nav-link-transactions')
    await expect.poll(() => isLit(from)).toBe(true)
    await settled(railBox(page))
    const timing = (token: Locator) =>
      lit(token).evaluate((el) => {
        const cs = window.getComputedStyle(el)
        const ms = (v: string) => (v.trim().endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000)
        return {
          property: cs.transitionProperty,
          start: ms(cs.transitionDelay),
          end: ms(cs.transitionDelay) + ms(cs.transitionDuration),
        }
      })
    const moonMs = await mainNav(page)
      .locator('[class*="_moon_"]')
      .evaluate((el) => {
        const cs = window.getComputedStyle(el)
        const props = cs.transitionProperty.split(',').map((p) => p.trim())
        const durations = cs.transitionDuration.split(',').map((d) => d.trim())
        const d = durations[props.indexOf('transform') % durations.length]
        return d.endsWith('ms') ? parseFloat(d) : parseFloat(d) * 1000
      })
    expect(moonMs).toBe(320)
    // A page going out goes as the moon leaves it; the page coming in starts lighting at once and
    // is lit as the moon lands.
    const leaving = await timing(to)
    const arriving = await timing(from)
    expect(leaving).toMatchObject({ property: 'clip-path', start: 0 })
    expect(leaving.end).toBeLessThanOrEqual(moonMs)
    expect(arriving).toMatchObject({ property: 'clip-path', start: 0 })
    expect(arriving.end).toBe(moonMs)

    // Every frame of one move at a tenth of the speed: only the wipe's circle changes on a disc, and
    // the resting glyph under it keeps its colour, so the wipe is the one change a token shows.
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Animation.enable')
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.1 })
    type Frames = {
      seen: string[]
      between: number
      count: number
      inkFrom: string[]
      inkTo: string[]
      /** Frames on which neither disc shows any light. */
      dark: number
      /** The lit radius of each disc on the first frame the page going out has begun to empty. */
      first: { out: number; in: number } | null
    }
    let frames: Frames
    try {
      // Read in the page on every animation frame, from the hash change until the discs are still.
      frames = await page.evaluate(
        () =>
          new Promise<Frames>((resolve) => {
            const rail = document.querySelector('[data-layout]') as HTMLElement
            const restingInk = (id: string) =>
              window.getComputedStyle(
                rail.querySelector(
                  `[data-test-id=nav-link-${id}] [class*="_disc_"] > svg`
                ) as Element
              ).color
            const inkFrom = new Set([restingInk('categories')])
            const inkTo = new Set([restingInk('transactions')])
            // The lit layer's radius in px: its clip circle's length and percentage parts, the
            // percentage taken of the disc (a square's reference radius is its side).
            const litRadius = (id: string) => {
              const el = rail.querySelector(
                `[data-test-id=nav-link-${id}] [class*="_lit_"]`
              ) as HTMLElement
              const clip = /^circle\((.*) at /.exec(window.getComputedStyle(el).clipPath)?.[1] ?? ''
              const side = el.getBoundingClientRect().width
              let px = 0
              for (const [, n, unit] of clip.matchAll(/(-?[\d.]+)(px|%)/g)) {
                px += unit === '%' ? (parseFloat(n) / 100) * side : parseFloat(n)
              }
              return px
            }
            const full = litRadius('categories')
            let dark = 0
            let first: Frames['first'] = null
            const seen = new Set<string>()
            let between = 0
            let count = 0
            const t0 = window.performance.now()
            const step = () => {
              count++
              inkFrom.add(restingInk('categories'))
              inkTo.add(restingInk('transactions'))
              const props = document
                .getAnimations()
                .filter((a) => {
                  const target = (a.effect as KeyframeEffect | null)?.target
                  return (
                    target instanceof Element &&
                    rail.contains(target) &&
                    !!target.closest('[class*="_disc_"]')
                  )
                })
                .map((a) =>
                  a instanceof CSSTransition
                    ? a.transitionProperty
                    : a instanceof CSSAnimation
                      ? `animation ${a.animationName}`
                      : 'script'
                )
              props.forEach((p) => seen.add(p))
              const clips = [...rail.querySelectorAll('[class*="_lit_"]')].map(
                (el) => window.getComputedStyle(el).clipPath
              )
              if (clips.some((c) => !/^circle\((0px|100%) at /.test(c))) between++
              const [out, coming] = [litRadius('categories'), litRadius('transactions')]
              if (out <= 0 && coming <= 0) dark++
              if (first === null && out < full) first = { out, in: coming }
              if ((props.length === 0 && between > 0) || window.performance.now() - t0 > 8000) {
                resolve({
                  seen: [...seen],
                  between,
                  count,
                  inkFrom: [...inkFrom],
                  inkTo: [...inkTo],
                  dark,
                  first,
                })
              } else {
                requestAnimationFrame(step)
              }
            }
            window.location.hash = '#transactions'
            requestAnimationFrame(step)
          })
      )
    } finally {
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 })
      await cdp.detach()
    }
    expect(frames.seen).toEqual(['clip-path'])
    expect(frames.between).toBeGreaterThan(10)
    // On the first frame the old disc empties, the new one is already lighting; on no frame are
    // both dark.
    expect(frames.first?.in, 'the new disc on the first frame of the move').toBeGreaterThan(0)
    expect(frames.dark, 'frames with both discs dark').toBe(0)
    expect(frames.inkFrom, "the page going out: its resting glyph's colours").toHaveLength(1)
    expect(frames.inkTo, "the page coming in: its resting glyph's colours").toHaveLength(1)
    await expectCurrent(page, 'transactions')
    await expect.poll(() => isLit(to)).toBe(true)
    expect(await isLit(from)).toBe(false)
  })

  test('draws every glyph at one weight, 1.3 to 1.5 px, on the rail, its panel and the open layout', async ({
    page,
  }) => {
    await openRail(page)
    const check = async (where: string) => {
      const strokes = await glyphStrokes(page)
      expect(strokes.length, where).toBeGreaterThan(10)
      expect(
        strokes.filter((s) => s.px < 1.3 || s.px > 1.5),
        where
      ).toEqual([])
    }
    await check('rail')
    await chipOf(page).click()
    await expect(popover(page)).toBeVisible()
    await check('rail with the household panel')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Keep the sidebar open' }).click()
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    await settled(railBox(page))
    await check('open layout')
  })

  test("sets each group's satellites apart from the next group's, every dot 2 px clear", async ({
    page,
  }) => {
    await openRail(page)
    await expectGroupsApart(page)
  })

  test("fades a group's satellites, and the moon on one, while its pill is out, and brings them back", async ({
    page,
  }) => {
    await openRail(page, { hash: 'budgets' })
    const planning = groupToken(page, 'planning')
    const pill = planning.locator('[class*="_pill_"]')
    const sats = planning.locator('[data-sat]')
    const moon = mainNav(page).locator('[class*="_moon_"]')
    await expect(moon).toHaveCSS('opacity', '1')
    const opacities = () =>
      sats.evaluateAll((all) => all.map((el) => window.getComputedStyle(el).opacity))
    // The dots fade as the pill does: the same duration, no delay of their own.
    const fade = (loc: Locator) =>
      loc.first().evaluate((el) => {
        const cs = window.getComputedStyle(el)
        const props = cs.transitionProperty.split(',').map((p) => p.trim())
        const pick = (list: string) => {
          const all = list.split(',').map((v) => v.trim())
          return all[props.indexOf('opacity') % all.length]
        }
        return { duration: pick(cs.transitionDuration), delay: pick(cs.transitionDelay) }
      })
    await page.keyboard.press('Tab')
    await planning.focus()
    await expect(pill).toHaveCSS('opacity', '1')
    await expect.poll(opacities).toEqual(['0', '0', '0', '0'])
    await expect(moon).toHaveCSS('opacity', '0')
    expect(await fade(sats)).toEqual({ duration: (await fade(pill)).duration, delay: '0s' })
    // The pill goes, the dots and the moon come back.
    await page.getByTestId('nav-link-progress').focus()
    await expect(pill).toHaveCSS('opacity', '0')
    await expect.poll(opacities).toEqual(['1', '1', '1', '1'])
    await expect(moon).toHaveCSS('opacity', '1')
  })

  test('without :has(), the keyboard still opens a pill and fades the satellites', async ({
    page,
  }) => {
    // :has() came to Chrome in 105, to Safari in 15.4 and to Firefox in 121. A browser without it
    // drops every rule that uses it, as this does, so the rules that show the keyboard's pill
    // leave it out: only the rules that keep it shut beside an open flyout need it.
    await openRail(page, { hash: 'budgets' })
    const dropped = await page.evaluate(() => {
      let count = 0
      const drop = (list: CSSStyleSheet | CSSGroupingRule) => {
        for (let i = list.cssRules.length - 1; i >= 0; i--) {
          const rule = list.cssRules[i]
          if (rule instanceof CSSStyleRule && rule.selectorText.includes(':has(')) {
            list.deleteRule(i)
            count += 1
          } else if (rule instanceof CSSGroupingRule) drop(rule)
        }
      }
      for (const sheet of document.styleSheets) drop(sheet)
      return count
    })
    expect(dropped).toBeGreaterThan(0)
    const planning = groupToken(page, 'planning')
    await page.keyboard.press('Tab')
    await planning.focus()
    await expect(planning.locator('[class*="_pill_"]')).toHaveCSS('opacity', '1')
    await expect
      .poll(() =>
        planning
          .locator('[data-sat]')
          .evaluateAll((all) => all.map((el) => window.getComputedStyle(el).opacity))
      )
      .toEqual(['0', '0', '0', '0'])
    await page.getByTestId('nav-link-progress').focus()
    await expect(page.getByTestId('nav-link-progress').locator('[class*="_pill_"]')).toHaveCSS(
      'opacity',
      '1'
    )
  })

  test("keeps each satellite clear of its token's focus ring and inside the rail", async ({
    page,
  }) => {
    await openRail(page)
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await expectSatellitesClear(page)
  })

  test('in the open layout, sets group rows as wide as page rows, their chevrons on one line, and no satellites', async ({
    page,
  }) => {
    await openRail(page, { store: { sidebarPinned: '1' } })
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    await settled(railBox(page))
    const m = await page.evaluate(
      (ids) => {
        const rail = document.querySelector('[data-layout]') as HTMLElement
        const pageRow = (
          rail.querySelector('[data-test-id="nav-link-dashboard"]') as HTMLElement
        ).getBoundingClientRect()
        const groups = ids.map(
          (id) => rail.querySelector(`button[aria-controls="rail-group-${id}"]`) as HTMLElement
        )
        return {
          page: [pageRow.left, pageRow.width],
          groups: groups.map((g) => [
            g.getBoundingClientRect().left,
            g.getBoundingClientRect().width,
          ]),
          chevrons: groups.map(
            (g) =>
              (g.querySelector('[class*="_chev_"]') as HTMLElement).getBoundingClientRect().right
          ),
          satellites: [...rail.querySelectorAll('[data-sat]')].filter((s) => s.checkVisibility())
            .length,
        }
      },
      GROUPS.map((g) => g.id)
    )
    m.groups.forEach(([left, width], i) => {
      near(left, m.page[0], `${GROUPS[i].id}: the row's left edge`)
      near(width, m.page[1], `${GROUPS[i].id}: the row's width`)
    })
    expect(Math.max(...m.chevrons) - Math.min(...m.chevrons)).toBeLessThanOrEqual(0.5)
    expect(m.satellites).toBe(0)

    // One label column: a group's pages, unfolded, start their labels where the group's does.
    await groupToken(page, 'planning').click()
    await expect(groupToken(page, 'planning')).toHaveAttribute('aria-expanded', 'true')
    const column = await textStart(groupToken(page, 'planning').locator('[class*="_pill_"]'))
    for (const id of GROUPS[0].pages) {
      const at = await page.getByTestId(`nav-link-${id}`).evaluate((a) => {
        const words = [...a.childNodes].find((n) => n.nodeType === Node.TEXT_NODE) as Node
        const r = document.createRange()
        r.selectNodeContents(words)
        return r.getBoundingClientRect().left
      })
      near(at, column, `${id}: its label's first letter`)
    }
    near(
      column,
      await textStart(page.getByTestId('nav-link-dashboard').locator('[class*="_pill_"]')),
      "the group's label against a page's"
    )
  })

  test("pads every flyout evenly, ends its arc under the border, and sets the pin and the wordmark on the head's lines", async ({
    page,
  }) => {
    await openRail(page)
    const pads: Record<string, number> = {}
    for (const { id } of GROUPS) {
      await groupToken(page, id).click()
      const fly = page.locator(`#rail-group-${id}`)
      await expect(fly).toBeVisible()
      await settled(fly)
      const m = await fly.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const inner = box.right - parseFloat(window.getComputedStyle(el).borderRightWidth)
        let right = -Infinity
        for (const t of el.querySelectorAll('a, [class*="_caption_"]')) {
          const r = document.createRange()
          r.selectNodeContents(t)
          right = Math.max(right, r.getBoundingClientRect().right)
        }
        const arc = el.querySelector('svg[class*="_arc_"]') as SVGSVGElement
        const ab = arc.getBoundingClientRect()
        const n = [
          ...(arc.querySelector('path')?.getAttribute('d') ?? '').matchAll(/-?[\d.]+/g),
        ].map((x) => Number(x[0]))
        return {
          pad: inner - right,
          clip: window.getComputedStyle(arc).clipPath,
          w: ab.width,
          h: ab.height,
          ends: [
            [n[0], n[1]],
            [n[n.length - 2], n[n.length - 1]],
          ],
        }
      })
      pads[id] = m.pad
      // Both ends of the arc pass under the border the same way: on or past its inner rounded edge.
      expect(m.clip, id).toMatch(/round 21px/)
      for (const [x, y] of m.ends) {
        const r = 21
        const qx = Math.abs(x - m.w / 2) - (m.w / 2 - r)
        const qy = Math.abs(y - m.h / 2) - (m.h / 2 - r)
        const outside =
          Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
        expect(outside, `${id}: the arc's end at ${x}, ${y}`).toBeGreaterThanOrEqual(-0.01)
      }
      await page.keyboard.press('Escape')
      await expect(fly).toBeHidden()
    }
    const all = Object.values(pads)
    expect(Math.max(...all) - Math.min(...all), JSON.stringify(pads)).toBeLessThanOrEqual(2)

    await page.getByRole('button', { name: 'Keep the sidebar open' }).click()
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    await settled(railBox(page))
    const head = await page.evaluate(() => {
      const rail = document.querySelector('[data-layout]') as HTMLElement
      const mid = (el: Element) => {
        const b = el.getBoundingClientRect()
        return b.top + b.height / 2
      }
      return {
        logo: mid(rail.querySelector('svg[viewBox="0 0 96 96"]') as Element),
        pin: mid(rail.querySelector('[class*="_pin_"]') as Element),
      }
    })
    near(head.pin, head.logo, "the pin's centre line")
    near(
      await textStart(railBox(page).locator('[class*="_wordmark_"]')),
      await textStart(page.getByTestId('nav-link-dashboard').locator('[class*="_pill_"]')),
      "the wordmark's first letter"
    )
  })

  // Manage Account opens Settings, Account: a signed-in account is never asked to sign in.
  test('closes the household panel before Manage Account opens Settings on Account', async ({
    page,
  }) => {
    await openRail(page)
    await chipOf(page).click()
    await expect(popover(page)).toBeVisible()
    // The order the page changes in, as it happens: the panel's removal, then Account's arrival.
    await page.evaluate(() => {
      const log: string[] = []
      Object.assign(window, { railOrder: log })
      new MutationObserver((records) => {
        for (const r of records) {
          for (const n of r.removedNodes) {
            if (n instanceof Element && n.id === 'rail-household') log.push('panel closed')
          }
          for (const n of r.addedNodes) {
            if (
              n instanceof Element &&
              (n.matches('[data-test-id="settings-email-sign-in"]') ||
                n.querySelector('[data-test-id="settings-email-sign-in"]') !== null) &&
              !log.includes('account opened')
            ) {
              log.push('account opened')
            }
          }
        }
      }).observe(document.body, { childList: true, subtree: true })
    })
    await popover(page).getByRole('button', { name: 'Manage Account' }).click()
    await expect(page.getByTestId('settings-email-sign-in')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('settings-section-account')).toBeVisible()
    await expect(popover(page)).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Sign In' })).toHaveCount(0)
    expect(
      await page.evaluate(() => (window as unknown as { railOrder: string[] }).railOrder)
    ).toEqual(['panel closed', 'account opened'])
  })

  test("rings a focused profile checkbox the rail's way, whether Enter opened the panel or Tab reached it", async ({
    page,
  }) => {
    await openRail(page)
    const focusColour = await resolveVar(page, '--sidebar-focus')
    const ringNow = () =>
      popover(page).evaluate((pop) => {
        const input = pop.querySelector('input:focus') as HTMLInputElement | null
        if (!input) return 'nothing focused'
        const cell = window.getComputedStyle(input.parentElement as HTMLElement)
        const own = window.getComputedStyle(input)
        return [
          cell.outlineStyle,
          cell.outlineWidth,
          cell.outlineColor,
          cell.outlineOffset,
          own.outlineStyle,
        ].join(' ')
      })
    const want = `solid 2px ${focusColour} 2px none`
    const first = popover(page).locator('[data-profile-id] input').first()
    // From the keyboard: Enter on the chip opens the panel onto the first checkbox.
    await chipOf(page).focus()
    await page.keyboard.press('Enter')
    await expect(popover(page)).toBeVisible()
    await expect(first).toBeFocused()
    await expect.poll(ringNow).toBe(want)
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    // Opened by a click, then a walk away and back onto the checkbox from the keyboard.
    await chipOf(page).click()
    await expect(popover(page)).toBeVisible()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    await expect(first).toBeFocused()
    await expect.poll(ringNow).toBe(want)
  })

  test('sets the household panel on two edges: one for its marks, one for its words', async ({
    page,
  }) => {
    await openRail(page)
    await chipOf(page).click()
    await expect(popover(page)).toBeVisible()
    await settled(popover(page))
    const m = await popover(page).evaluate((pop) => {
      const centre = (el: Element) => {
        const b = el.getBoundingClientRect()
        return b.left + b.width / 2
      }
      const textLeft = (node: Node) => {
        const r = document.createRange()
        r.selectNodeContents(node)
        return r.getBoundingClientRect().left
      }
      const words = (button: Element) =>
        [...button.childNodes].find(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()
        ) as Node
      const acts = [...pop.querySelectorAll('button[class*="_pop-act_"]')]
      return {
        heading: textLeft(pop.querySelector('[class*="_pop-title_"]') as Element),
        markEdge: (
          pop.querySelector('[data-profile-id] [class*="_pop-check_"] > i') as Element
        ).getBoundingClientRect().left,
        iconEdges: acts.map(
          (a) => (a.querySelector('svg') as Element).getBoundingClientRect().left
        ),
        marks: [...pop.querySelectorAll('[data-profile-id] [class*="_pop-check_"] > i')].map(
          centre
        ),
        icons: acts.map((a) => centre(a.querySelector('svg') as Element)),
        names: [...pop.querySelectorAll('[data-profile-id] [class*="_pop-name_"]')].map(textLeft),
        labels: acts.map((a) => textLeft(words(a))),
      }
    })
    expect(m.marks.length).toBeGreaterThan(0)
    expect(m.icons.length).toBeGreaterThan(2)
    for (const x of [...m.marks, ...m.icons]) near(x, m.marks[0], 'a mark of the panel')
    for (const x of [...m.names, ...m.labels]) near(x, m.names[0], 'the words of the panel')
    // The heading starts on the marks' edge: the ticks' and the action icons' left.
    for (const x of m.iconEdges) near(x, m.markEdge, "an action icon's left edge")
    near(m.heading, m.markEdge, "the heading's first letter")
  })
})

test.describe('the captioned rail on a tablet', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })

  test('opens a group on a tap and reaches every page by touch', async ({ page }) => {
    await openRail(page)
    await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
    await expect(page.locator('main')).toHaveCSS('margin-left', '96px')
    await expect(page.getByRole('button', { name: 'Keep the sidebar open' })).toHaveCount(0)
    for (const id of EVERYDAY) {
      const token = page.getByTestId(`nav-link-${id}`)
      expect((await token.boundingBox())?.height).toBeGreaterThanOrEqual(44)
      await token.tap()
      await expectCurrent(page, id)
    }
    for (const group of GROUPS) {
      for (const id of group.pages) {
        await groupToken(page, group.id).tap()
        await expect(groupToken(page, group.id)).toHaveAttribute('aria-expanded', 'true')
        const link = page.locator(`#rail-group-${group.id}`).getByTestId(`nav-link-${id}`)
        expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44)
        await link.tap()
        await expectCurrent(page, id)
      }
    }
    await page.getByTestId('nav-link-settings').tap()
    await expectCurrent(page, 'settings')
  })

  test("sets each group's satellites apart from the next group's, every dot 2 px clear", async ({
    page,
  }) => {
    await openRail(page)
    await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
    await expectGroupsApart(page)
  })

  test('draws every glyph at one weight, its satellites clear of the focus ring', async ({
    page,
  }) => {
    await openRail(page)
    await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
    const strokes = await glyphStrokes(page)
    expect(strokes.length).toBeGreaterThan(10)
    expect(strokes.filter((s) => s.px < 1.3 || s.px > 1.5)).toEqual([])
    await expectSatellitesClear(page)
  })

  test("captions the chip with the profile's name, within its column, and cuts no caption mid-letter", async ({
    page,
  }) => {
    await openRail(page)
    const read = await page.evaluate(() => {
      const rail = document.querySelector('[data-layout]') as HTMLElement
      const chip = rail.querySelector('[data-test-id="profile-dropdown-btn"]') as HTMLElement
      const caption = chip.querySelector('[class*="_pill_"]') as HTMLElement
      const style = window.getComputedStyle(chip)
      const column =
        chip.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const cut = [...rail.querySelectorAll('[class*="_pill_"]')]
        .filter((p) => !chip.contains(p))
        .filter((p) => p.scrollWidth > p.clientWidth + 0.5)
        .map((p) => p.textContent)
      return { shown: caption.innerText, width: caption.getBoundingClientRect().width, column, cut }
    })
    expect(read.shown).toBeTruthy()
    expect(read.width).toBeLessThanOrEqual(read.column)
    expect(read.column).toBeLessThanOrEqual(80)
    expect(read.cut).toEqual([])
    // The caption is the profile's name, which is the chip's name too.
    expect((await chipOf(page).getAttribute('aria-label'))?.startsWith(read.shown)).toBe(true)
  })
})

/**
 * The household without a server account: local-first mode has no account session. The chip stays
 * visible and opens straight to a quiet status caption and one-click Sign In, never showing Logout
 * or Manage Account. (The Login token takes its place only when there is no profile at all, which
 * local-first never shows: it makes a profile before the first page.)
 */
test.describe('the household in local-first mode', () => {
  test.use({ viewport: { width: 1280, height: 720 }, storageState: { cookies: [], origins: [] } })

  test('shows the chip, never Login beside it, and offers Sign In without Logout or Manage Account @smoke', async ({
    page,
  }) => {
    await openRail(page, { store: { finance_storage_mode: 'serverless' } })
    const login = railBox(page).getByRole('button', { name: 'Login', exact: true })
    await expect(login).toHaveCount(0)
    await chipOf(page).click()
    await expect(popover(page).getByTestId('household-auth-status')).toHaveText('Example data')
    await expect(popover(page).getByRole('button', { name: 'Sign In' })).toBeVisible()
    await expect(popover(page).getByRole('button', { name: 'Manage Account' })).toHaveCount(0)
    await expect(popover(page).getByRole('button', { name: 'Logout' })).toHaveCount(0)
    await popover(page).getByRole('button', { name: 'Sign In' }).click()
    await expect(page.locator('#login-email')).toBeVisible({ timeout: 30_000 })
    expect(await page.evaluate(() => localStorage.getItem('finance_storage_mode'))).toBe(
      'self-hosted'
    )
  })

  test("stops the pill of a long name at the open rail's width on the 76 px rail, and cuts the name", async ({
    page,
  }) => {
    await openRail(page, { store: { finance_storage_mode: 'serverless' } })
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    const name = 'Household budget for the long winter months'
    await chipOf(page).click()
    await popover(page).getByTestId('profile-create-item').click()
    await page.getByTestId('profile-name-input').fill(name)
    await page.getByTestId('profile-create-submit').click()
    await expect(page.getByTestId('profile-modal')).toBeHidden()
    await expect(chipOf(page)).toHaveAttribute('aria-label', new RegExp(`^${name}`))
    await page.mouse.move(900, 400)
    await chipOf(page).hover()
    const pill = chipOf(page).locator('[class*="_pill_"]')
    await expect(pill).toHaveCSS('opacity', '1')
    const read = await pill.evaluate((el) => {
      const cut = el.querySelector('[class*="_chip-name_"]') as HTMLElement
      return {
        width: el.getBoundingClientRect().width,
        cut: cut.scrollWidth > cut.clientWidth,
        overflow: window.getComputedStyle(cut).textOverflow,
      }
    })
    expect(read.width).toBeLessThanOrEqual(248)
    expect(read.cut).toBe(true)
    expect(read.overflow).toBe('ellipsis')
  })

  test("draws the chip's letters at 12 px or more in every layout", async ({ page }) => {
    await openRail(page, { store: { finance_storage_mode: 'serverless' } })
    const letters = chipOf(page).locator('[class*="_initial_"]')
    for (const [width, layout] of [
      [1280, 'rail'],
      [1440, 'open'],
      [900, 'captioned'],
    ] as const) {
      await page.setViewportSize({ width, height: 900 })
      await expect(shell(page)).toHaveAttribute('data-rail', layout)
      const size = await letters.evaluate((el) => parseFloat(window.getComputedStyle(el).fontSize))
      expect(size, layout).toBeGreaterThanOrEqual(12)
    }
  })

  test("names the primary profile and the others' count on the open rail, the name giving way first", async ({
    page,
  }) => {
    await openRail(page, { store: { finance_storage_mode: 'serverless', sidebarPinned: '1' } })
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    // Tick every profile, then close from outside, which applies the ticks.
    await chipOf(page).click()
    const unticked = popover(page).locator('[data-profile-id] input:not(:checked)')
    while ((await unticked.count()) > 0) await unticked.first().click()
    const primary = await popover(page)
      .locator('[data-profile-id]:has([class*="_pop-tag_"]) [class*="_pop-name_"]')
      .innerText()
    await page.mouse.click(900, 30)
    await expect(popover(page)).toHaveCount(0)
    await expect(chipOf(page)).toHaveAttribute('aria-label', `${primary} and 2 more profiles`)
    const label = chipOf(page).locator('[class*="_pill_"]')
    await expect(label).toHaveText(`${primary} + 2`)
    const read = await page.evaluate(() => {
      const rail = document.querySelector('[data-layout]') as HTMLElement
      const chip = rail.querySelector('[data-test-id="profile-dropdown-btn"]') as HTMLElement
      const name = chip.querySelector('[class*="_chip-name_"]') as HTMLElement
      const more = chip.querySelector('[class*="_chip-more_"]') as HTMLElement
      const r = rail.getBoundingClientRect()
      const c = chip.getBoundingClientRect()
      return {
        rail: [r.left, r.right],
        chip: [c.left, c.right],
        cut: name.scrollWidth > name.clientWidth,
        overflow: window.getComputedStyle(name).textOverflow,
        moreShown: more.scrollWidth <= more.clientWidth + 0.5,
        moreRight: more.getBoundingClientRect().right,
        chev: (chip.querySelector('[class*="_chip-chev_"]') as HTMLElement).getBoundingClientRect()
          .left,
      }
    })
    // One row's inset (8 px) from each side of the rail, like every other row.
    expect(read.chip[0]).toBeGreaterThanOrEqual(read.rail[0] + 8)
    expect(read.chip[1]).toBeLessThanOrEqual(read.rail[1] - 8)
    // The demo's long names end in an ellipsis; the count always shows, before the chevron.
    expect(read.cut).toBe(true)
    expect(read.overflow).toBe('ellipsis')
    expect(read.moreShown).toBe(true)
    expect(read.moreRight).toBeLessThanOrEqual(read.chev)
    // The label starts on the labels' line.
    near(
      await textStart(label),
      await textStart(page.getByTestId('nav-link-settings').locator('[class*="_pill_"]')),
      "the chip label's first letter"
    )

    // On a tablet the caption is the name alone, cut like the other captions.
    await page.setViewportSize({ width: 900, height: 1000 })
    await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
    await expect(label).toHaveText(primary, { useInnerText: true })
    const caption = await page.evaluate(() => {
      const rail = document.querySelector('[data-layout]') as HTMLElement
      const pill = (sel: string) => rail.querySelector(`${sel} [class*="_pill_"]`) as HTMLElement
      const look = (el: HTMLElement) => {
        const cs = window.getComputedStyle(el)
        return [cs.fontSize, cs.lineHeight, cs.color, cs.textOverflow, cs.whiteSpace].join(' ')
      }
      const chip = pill('[data-test-id="profile-dropdown-btn"]')
      return {
        chip: look(chip),
        settings: look(pill('[data-test-id="nav-link-settings"]')),
        inside: chip.getBoundingClientRect().right <= rail.getBoundingClientRect().right,
      }
    })
    expect(caption.chip).toBe(caption.settings)
    expect(caption.inside).toBe(true)
  })

  test('draws one profile as a token with two letters, and sets the chip as a row of the open layout', async ({
    page,
  }) => {
    await openRail(page, { store: { finance_storage_mode: 'serverless' } })
    await chipOf(page).click()
    const name = await popover(page)
      .locator('[data-profile-id]:has(input:checked) [class*="_pop-name_"]')
      .innerText()
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    const mark = discOf(chipOf(page))
    await expect(mark).toHaveCount(1)
    await expect(mark).toHaveText(initialsFor(name))
    // One profile alone: no satellite.
    await expect(mark.locator('[class*="_sat_"]')).toHaveCount(0)
    // Alone, the profile is drawn like a token: its size, its ring, its resting fill, its column.
    const look = (el: Locator) =>
      el.evaluate((node) => {
        const cs = window.getComputedStyle(node)
        const b = node.getBoundingClientRect()
        return {
          w: b.width,
          h: b.height,
          x: b.left + b.width / 2,
          fill: cs.backgroundColor,
          ring: cs.boxShadow,
        }
      })
    const settingsDisc = discOf(page.getByTestId('nav-link-settings'))
    for (const layout of ['rail', 'open'] as const) {
      if (layout === 'open') {
        await page.getByRole('button', { name: 'Keep the sidebar open' }).click()
        await expect(shell(page)).toHaveAttribute('data-rail', 'open')
      }
      await page.mouse.move(900, 400)
      await settled(railBox(page))
      const [got, want] = [await look(mark), await look(settingsDisc)]
      near(got.w, want.w, `${layout}: the mark's width`)
      near(got.h, want.h, `${layout}: the mark's height`)
      near(got.x, want.x, `${layout}: the mark's centre`)
      expect(got.fill, layout).toBe(want.fill)
      expect(got.ring, layout).toBe(want.ring)
    }
    // Open, the chip is a row like Settings, and Tours is too: one width, the name on the labels'
    // line, the chevron at the row's end where the group rows end theirs.
    const row = await page.evaluate(() => {
      const rail = document.querySelector('[data-layout]') as HTMLElement
      const q = (s: string) => rail.querySelector(s) as HTMLElement
      const box = (el: Element) => el.getBoundingClientRect()
      const settings = q('[data-test-id="nav-link-settings"]')
      const tours = q('[data-test-id="whats-new-btn"]')
      const chip = q('[data-test-id="profile-dropdown-btn"]')
      return {
        settings: [box(settings).left, box(settings).right],
        tours: [box(tours).left, box(tours).right],
        chip: [box(chip).left, box(chip).right],
        chev: box(chip.querySelector('[class*="_chip-chev_"]') as Element).right,
        groupChev: box(q('button[aria-controls="rail-group-planning"] [class*="_chev_"]')).right,
      }
    })
    near(row.chip[0], row.settings[0], "the chip row's left edge")
    near(row.chip[1], row.settings[1], "the chip row's right edge")
    near(row.tours[0], row.settings[0], "the Tours row's left edge")
    near(row.tours[1], row.settings[1], "the Tours row's right edge")
    near(row.chev, row.groupChev, "the chip's chevron")
    near(
      await textStart(chipOf(page).locator('[class*="_pill_"]')),
      await textStart(page.getByTestId('nav-link-settings').locator('[class*="_pill_"]')),
      "the profile name's first letter"
    )
  })

  test("draws several profiles as the primary's token with a satellite for each other one, never lit", async ({
    page,
  }) => {
    await openRail(page, { store: { finance_storage_mode: 'serverless' } })
    await chipOf(page).click()
    const unticked = popover(page).locator('[data-profile-id] input:not(:checked)')
    while ((await unticked.count()) > 0) await unticked.first().click()
    const primary = await popover(page)
      .locator('[data-profile-id]:has([class*="_pop-tag_"]) [class*="_pop-name_"]')
      .innerText()
    await page.mouse.click(900, 30)
    await expect(popover(page)).toHaveCount(0)
    const disc = discOf(chipOf(page))
    await expect(disc).toHaveCount(1)
    await expect(disc).toHaveText(initialsFor(primary))
    // Two satellites, placed and drawn as a group token's three are: the same ring, size and colour.
    const sats = (token: Locator) =>
      token.evaluate((el) => {
        const d = (el.querySelector('[class*="_disc_"]') as HTMLElement).getBoundingClientRect()
        return [...el.querySelectorAll('[class*="_sat_"]')].map((s) => {
          const b = s.getBoundingClientRect()
          const cs = window.getComputedStyle(s)
          return {
            r: Math.hypot(
              b.x + b.width / 2 - (d.x + d.width / 2),
              b.y + b.height / 2 - (d.y + d.height / 2)
            ),
            dy: b.y + b.height / 2 - (d.y + d.height / 2),
            size: b.width,
            fill: cs.backgroundColor,
          }
        })
      })
    const [chip, group] = [await sats(chipOf(page)), await sats(groupToken(page, 'reports'))]
    expect(chip).toHaveLength(2)
    expect(group).toHaveLength(3)
    for (const s of chip) {
      near(s.r, group[0].r, "a profile satellite's distance from the disc")
      expect(s.size).toBe(group[0].size)
      expect(s.fill).toBe(group[0].fill)
    }
    // Centred on the disc's right, one step apart: two of them sit where a group's 1st and 3rd
    // would be halved, mirrored about the centre line.
    near(chip[0].dy, -chip[1].dy, 'the two satellites mirror each other')
    // Never the accent fill: that marks the page on screen.
    const accent = await resolveVar(page, '--sidebar-accent')
    expect(await disc.evaluate((d) => window.getComputedStyle(d).backgroundColor)).not.toBe(accent)

    // Its name pill out on a hover, its satellites go with it, and come back when it goes.
    const dots = () =>
      disc
        .locator('[class*="_sat_"]')
        .evaluateAll((all) => all.map((el) => window.getComputedStyle(el).opacity))
    await chipOf(page).hover()
    await expect(chipOf(page).locator('[class*="_pill_"]')).toHaveCSS('opacity', '1')
    await expect.poll(dots).toEqual(['0', '0'])
    await page.mouse.move(900, 400)
    await expect(chipOf(page).locator('[class*="_pill_"]')).toHaveCSS('opacity', '0')
    await expect.poll(dots).toEqual(['1', '1'])
  })
})

test.describe('200 % zoom of a 1280 px window', () => {
  test.use({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 2 })

  test('leaves no sideways scroll', async ({ page }) => {
    await openRail(page)
    const pages = [
      ['dashboard', 'dashboard-container'],
      ['transactions', 'page-transactions'],
      ['budgets', 'budgets-page'],
    ]
    for (const [id, ready] of pages) {
      await page.evaluate((hash) => {
        window.location.hash = hash
      }, id)
      await expect(page.getByTestId(ready)).toBeVisible()
      const { scrollWidth, clientWidth } = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }))
      expect(scrollWidth, id).toBeLessThanOrEqual(clientWidth)
    }
  })
})
