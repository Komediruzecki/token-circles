import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import type { Locator, Page } from '@playwright/test'

/**
 * The Orbit rail of the redesign (slice R1), with the gate open.
 *
 * Every case opens the gate through `localStorage.tc_redesign = '1'` before the first load. Rule 2
 * of src/core/redesignGate.ts honours it in mode development, which is what the E2E server runs,
 * so these specs share the server the closed-gate specs use. They run signed in as the fixture
 * account (the saved storageState).
 *
 * The page lists below are the design (brief section 4), written out rather than imported, so the
 * rail is checked against the design and not against itself.
 */

type Theme = 'light' | 'dark'

const EVERYDAY = ['dashboard', 'transactions', 'categories', 'accounts', 'bills', 'progress']
const GROUPS = [
  { id: 'planning', label: 'Planning', pages: ['budgets', 'goals', 'loans', 'retirement'] },
  { id: 'calculators', label: 'Calculators', pages: ['compound', 'emergency', 'rentBuy'] },
  { id: 'reports', label: 'Reports', pages: ['analytics', 'portfolio', 'tags'] },
  { id: 'tools', label: 'Tools', pages: ['housing', 'counterparties', 'import'] },
]

async function openRail(page: Page, opts: { theme?: Theme; store?: Record<string, string> } = {}) {
  await page.addInitScript(
    ({ theme, store }) => {
      try {
        // The first document only: a reload keeps what the page itself stored, such as the pin.
        if (sessionStorage.getItem('rail-spec') === '1') return
        sessionStorage.setItem('rail-spec', '1')
        localStorage.setItem('tc_redesign', '1')
        localStorage.removeItem('sidebarPinned')
        localStorage.removeItem('sidebarGroupsOpen')
        if (theme) localStorage.setItem('finance-theme', theme)
        for (const [key, value] of Object.entries(store)) localStorage.setItem(key, value)
      } catch {
        /* a frame without storage */
      }
    },
    { theme: opts.theme ?? null, store: opts.store ?? {} }
  )
  await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('profile-dropdown-btn')).toBeVisible({ timeout: 20000 })
}

const shell = (page: Page) => page.getByTestId('app-shell')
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

  test('opens every page from the keyboard alone, and arrows in the rail leave the period alone @smoke', async ({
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

  test('keeps the pin across a reload, and lets the width decide without it @smoke', async ({
    page,
  }) => {
    await openRail(page)
    const pin = page.getByRole('button', { name: 'Keep the sidebar open' })
    await expect(shell(page)).toHaveAttribute('data-rail', 'rail')
    await expect(page.locator('main')).toHaveCSS('margin-left', '76px')
    await pin.click()
    await expect(pin).toHaveAttribute('aria-pressed', 'true')
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    await expect(page.locator('main')).toHaveCSS('margin-left', '248px')
    await page.reload()
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    expect(await page.evaluate(() => localStorage.getItem('sidebarPinned'))).toBe('1')
    await pin.click()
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
    await expect(page.locator('main')).toHaveCSS('margin-left', '88px')
    // The phone keeps today's drawer until the rail's own arrives.
    await page.setViewportSize({ width: 700, height: 900 })
    await expect(shell(page)).not.toHaveAttribute('data-rail', /./)
    await expect(page.getByRole('button', { name: 'Toggle sidebar' })).toBeVisible()
  })

  test("opens today's profile menu from the household chip, and Escape hands focus back @smoke", async ({
    page,
  }) => {
    await openRail(page)
    const chip = page.getByTestId('profile-dropdown-btn')
    await chip.click()
    const menu = page.locator('#rail-household')
    await expect(menu).toBeVisible()
    await expect(chip).toHaveAttribute('aria-expanded', 'true')
    expect(await menu.locator('[data-profile-id]').count()).toBeGreaterThan(0)
    await expect(menu.getByTestId('profile-create-item')).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Manage Account' })).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Logout' })).toBeVisible()
    const box = await menu.boundingBox()
    expect(box).not.toBeNull()
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(76)
      expect(box.y + box.height).toBeLessThanOrEqual(720)
    }
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(chip).toBeFocused()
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
      expect(rings.length).toBe(13)
      for (const { ring, bg } of rings) {
        const colour = /rgba?\([^)]+\)/.exec(ring)
        expect(colour, ring).not.toBeNull()
        if (!colour) continue
        const disc = over(parseColour(bg), railBg)
        expect(contrast(over(parseColour(colour[0]), disc), railBg)).toBeGreaterThanOrEqual(2)
      }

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
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Keep the sidebar open' }).click()
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    expect(await longer()).toEqual([])
  })
})

test.describe('the captioned rail on a tablet', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })

  test('opens a group on a tap and reaches every page by touch @smoke', async ({ page }) => {
    await openRail(page)
    await expect(shell(page)).toHaveAttribute('data-rail', 'captioned')
    await expect(page.locator('main')).toHaveCSS('margin-left', '88px')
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
