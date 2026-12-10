import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'
import type { Locator, Page } from '@playwright/test'

/**
 * The Orbit rail of the redesign (slices R1 and R2), with the gate open.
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
 * whether the list above them scrolls and fades.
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
    await expect(page.locator('main')).toHaveCSS('margin-left', '88px')
    // The phone keeps today's drawer until the rail's own arrives.
    await page.setViewportSize({ width: 700, height: 900 })
    await expect(shell(page)).not.toHaveAttribute('data-rail', /./)
    await expect(page.getByRole('button', { name: 'Toggle sidebar' })).toBeVisible()
  })

  test('opens the profile popover from the chip: beside the rail, focus inside, Escape back to the chip @smoke', async ({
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

  test('shows no focus ring after a mouse click on a profile checkbox, and one after Tab @smoke', async ({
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

  test('keeps Settings, Tours and the chip in reach while the list scrolls, and fades the list only then', async ({
    page,
  }) => {
    // Pinned open at 1280 x 720 with every group unfolded: the list is taller than its box.
    await openRail(page, { store: { sidebarPinned: '1', sidebarGroupsOpen: ALL_GROUPS_OPEN } })
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    const top = await footOf(page)
    expect(top.overflows).toBe(true)
    expect(top.more).toBe(true)
    expect(top.fade).toBe('1')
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
    expect(await page.evaluate(() => localStorage.getItem('sidebarGroupsOpen'))).toBeNull()
    // Folded by the user, it stays folded on the next visit, and still shows the page is in it.
    await groupToken(page, 'reports').click()
    await expect(groupToken(page, 'reports')).toHaveAttribute('aria-expanded', 'false')
    await page.reload()
    await expect(groupToken(page, 'reports')).toHaveAttribute('aria-expanded', 'false')
    await expect(groupToken(page, 'reports')).toHaveAttribute('data-current', '')
    await expect(groupToken(page, 'reports').locator('[class*="_disc_"]')).toHaveCSS(
      'box-shadow',
      /1\.5px inset/
    )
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
      // Six everyday pages, four groups, Settings and Tours; the chip draws circles instead.
      expect(rings.length).toBe(12)
      for (const { ring, bg } of rings) {
        const colour = /rgba?\([^)]+\)/.exec(ring)
        expect(colour, ring).not.toBeNull()
        if (!colour) continue
        const disc = over(parseColour(bg), railBg)
        expect(contrast(over(parseColour(colour[0]), disc), railBg)).toBeGreaterThanOrEqual(2)
      }
      // The chip's circles: the primary one filled, the others ringed, each 2:1 on the rail.
      const circles = await page
        .getByTestId('profile-dropdown-btn')
        .locator('[data-kind]')
        .evaluateAll((all) =>
          all.map((c) => {
            const cs = window.getComputedStyle(c)
            return {
              kind: (c as HTMLElement).dataset.kind,
              fill: cs.backgroundColor,
              ring: cs.borderTopStyle === 'none' ? cs.boxShadow : cs.borderTopColor,
            }
          })
        )
      expect(circles.length).toBeGreaterThan(0)
      for (const { kind, fill, ring } of circles) {
        const edge = kind === 'first' ? fill : /rgba?\([^)]+\)/.exec(ring)?.[0]
        expect(edge, `${kind} circle`).toBeDefined()
        if (!edge) continue
        expect(
          contrast(over(parseColour(edge), railBg), railBg),
          `${kind} circle`
        ).toBeGreaterThanOrEqual(2)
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
    await chipOf(page).click()
    await expect(popover(page)).toBeVisible()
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

  test('captions the chip within its column, and cuts no caption mid-letter', async ({ page }) => {
    await openRail(page)
    const read = await page.evaluate(() => {
      const rail = document.querySelector('[data-layout]') as HTMLElement
      const chip = rail.querySelector('[data-test-id="profile-dropdown-btn"]') as HTMLElement
      const after = window.getComputedStyle(chip, '::after')
      // The caption as laid out with nothing to stop it: the same words in the same font.
      const probe = document.createElement('span')
      probe.textContent = chip.dataset.caption ?? ''
      probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${after.font}`
      document.body.append(probe)
      const width = probe.getBoundingClientRect().width
      probe.remove()
      const style = window.getComputedStyle(chip)
      const column =
        chip.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const cut = [...rail.querySelectorAll('[class*="_pill_"]')]
        .filter((p) => !chip.contains(p))
        .filter((p) => p.scrollWidth > p.clientWidth + 0.5)
        .map((p) => p.textContent)
      return { caption: chip.dataset.caption, shown: after.content, width, column, cut }
    })
    expect(read.caption).toBeTruthy()
    expect(read.shown).toBe(`"${read.caption}"`)
    expect(read.width).toBeLessThanOrEqual(read.column)
    expect(read.column).toBeLessThanOrEqual(80)
    expect(read.cut).toEqual([])
    // The full names stay the chip's name.
    const name = await chipOf(page).getAttribute('aria-label')
    expect(name).toContain(read.caption!.split(' ')[0])
  })
})

/**
 * The household without a server account: local-first mode, signed in as its local user. The chip
 * stays when someone signs out, offering Sign In. (The Login token takes its place only when there
 * is no profile at all, which local-first never shows: it makes a profile before the first page.)
 */
test.describe('the household in local-first mode', () => {
  test.use({ viewport: { width: 1280, height: 720 }, storageState: { cookies: [], origins: [] } })

  test('shows the chip, never Login beside it, signed in and after Logout @smoke', async ({
    page,
  }) => {
    await openRail(page, { store: { finance_storage_mode: 'serverless' } })
    const login = railBox(page).getByRole('button', { name: 'Login', exact: true })
    await expect(login).toHaveCount(0)
    await chipOf(page).click()
    await expect(popover(page).getByRole('button', { name: 'Manage Account' })).toBeVisible()
    await popover(page).getByRole('button', { name: 'Logout' }).click()
    await expect(popover(page)).toHaveCount(0)
    await expect(chipOf(page)).toBeVisible()
    await expect(login).toHaveCount(0)
    await chipOf(page).click()
    await expect(popover(page).getByRole('button', { name: 'Sign In' })).toBeVisible()
    await expect(popover(page).getByRole('button', { name: 'Logout' })).toHaveCount(0)
  })

  test('keeps the chip inside the open rail with every profile in view, its names ending in an ellipsis', async ({
    page,
  }) => {
    await openRail(page, { store: { finance_storage_mode: 'serverless', sidebarPinned: '1' } })
    await expect(shell(page)).toHaveAttribute('data-rail', 'open')
    // Tick every profile, then close from outside, which applies the ticks.
    await chipOf(page).click()
    const unticked = popover(page).locator('[data-profile-id] input:not(:checked)')
    while ((await unticked.count()) > 0) await unticked.first().click()
    await page.mouse.click(900, 30)
    await expect(popover(page)).toHaveCount(0)
    await expect(chipOf(page)).toHaveAttribute('aria-label', /^3 profiles: /)
    const read = await page.evaluate(() => {
      const rail = document.querySelector('[data-layout]') as HTMLElement
      const chip = rail.querySelector('[data-test-id="profile-dropdown-btn"]') as HTMLElement
      const pill = chip.querySelector('[class*="_pill_"]') as HTMLElement
      const r = rail.getBoundingClientRect()
      const c = chip.getBoundingClientRect()
      return {
        rail: [r.left, r.right],
        chip: [c.left, c.right],
        pillRight: pill.getBoundingClientRect().right,
        cut: pill.scrollWidth > pill.clientWidth,
        overflow: window.getComputedStyle(pill).textOverflow,
      }
    })
    // One row's inset (8 px) from each side of the rail, like every other row.
    expect(read.chip[0]).toBeGreaterThanOrEqual(read.rail[0] + 8)
    expect(read.chip[1]).toBeLessThanOrEqual(read.rail[1] - 8)
    expect(read.pillRight).toBeLessThanOrEqual(read.chip[1])
    expect(read.cut).toBe(true)
    expect(read.overflow).toBe('ellipsis')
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
