import { expect, test } from '@playwright/test'
import { holdBack, RAIL_MODULE } from './rail-loading-helpers'
import {
  groupToken,
  openGate,
  PORTRAIT_INSETS,
  railBox,
  setInsets,
  shell,
  toggle,
} from './rail-phone-helpers'
import type { Locator, Page } from '@playwright/test'

/**
 * The Orbit rail on a phone, with the gate open: the drawer. The rail's open layout at 304 px with
 * 44 px rows, behind the `Toggle sidebar` button. It slides in from the left over a scrim, holds
 * the page behind it inert and still, takes focus, and gives it back to the toggle when Escape,
 * the scrim, the toggle or a link closes it. Phones held upright, touch, with a notch and a home
 * indicator (safe-area insets set through Chromium's override).
 */

const PHONES = [
  { width: 390, height: 844 },
  { width: 360, height: 740 },
]

const drawer = railBox
const scrim = (page: Page) => page.locator('[data-test-id="app-shell"] > [class*="_scrim_"]')
const isFocused = (target: Locator) => target.evaluate((el) => el === document.activeElement)
const box = async (target: Locator) => (await target.boundingBox())!

/**
 * Scrolls the drawer's list just enough for `row` to sit clear of its foot, which stays over the
 * list's end while the list scrolls (a short phone cannot show every row at once).
 */
async function clearOfFoot(row: Locator) {
  await row.evaluate((el) => {
    const list = el.closest('nav > div') as HTMLElement
    const foot = list.querySelector('[class*="_foot_"]') as HTMLElement
    const under = el.getBoundingClientRect().bottom - foot.getBoundingClientRect().top
    if (under > 0) list.scrollTop += Math.ceil(under)
  })
}

/** Opens the drawer with the toggle and waits for it to stop moving. */
async function openDrawer(page: Page) {
  await toggle(page).tap()
  await expect(drawer(page)).toHaveAttribute('data-drawer', 'open')
  await expect.poll(async () => (await box(drawer(page))).x).toBe(0)
}

for (const viewport of PHONES) {
  test.describe(`the drawer on a ${viewport.width} x ${viewport.height} phone`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true })

    test('is the open layout at 304 px, shut off screen until the toggle opens it', async ({
      page,
    }) => {
      await openGate(page, { insets: PORTRAIT_INSETS })
      await expect(shell(page)).toHaveAttribute('data-rail', 'drawer')
      await expect(drawer(page)).toHaveAttribute('data-layout', 'open')
      await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
      // Shut: drawn, off screen and inert, so the page has the whole width.
      expect(await box(drawer(page))).toMatchObject({ x: -304, width: 304 })
      expect(await drawer(page).evaluate((el) => (el as HTMLElement).inert)).toBe(true)
      expect((await box(page.locator('main'))).x).toBe(0)
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false')

      await openDrawer(page)
      expect(await box(drawer(page))).toEqual({
        x: 0,
        y: 0,
        width: 304,
        height: viewport.height,
      })
      expect(await drawer(page).evaluate((el) => (el as HTMLElement).inert)).toBe(false)
      await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true')
      // Labels beside the tokens, no satellites.
      await expect(drawer(page).getByTestId('nav-link-dashboard')).toContainText('Dashboard')
      const sats = await drawer(page)
        .locator('[data-sat]')
        .evaluateAll(
          (all) => all.filter((el) => window.getComputedStyle(el).display !== 'none').length
        )
      expect(sats).toBe(0)
    })

    test('sets every row at 44 px, a group’s pages included', async ({ page }) => {
      await openGate(page, { insets: PORTRAIT_INSETS })
      await openDrawer(page)
      await groupToken(page, 'planning').tap()
      const rows = await drawer(page)
        .locator('nav a, nav button, [data-test-id="profile-dropdown-btn"]')
        .evaluateAll((all) =>
          all
            .filter((el) => el.getClientRects().length > 0)
            .map((el) => ({
              name: el.textContent?.trim() || el.getAttribute('aria-label'),
              height: el.getBoundingClientRect().height,
              width: el.getBoundingClientRect().width,
            }))
        )
      // Six everyday pages, four groups, Planning's four pages, Settings, Tours and the chip.
      expect(rows.length).toBe(17)
      for (const row of rows) expect(row.height, row.name ?? '').toBe(44)
      // As wide as the drawer less 8 px on each side, or as a group's page, from its node.
      for (const row of rows) expect(row.width, row.name ?? '').toBeGreaterThanOrEqual(261)
    })

    test('opens a group in place without moving it when its first page fits, and reveals its first page when hidden behind the foot', async ({
      page,
    }) => {
      await openGate(page, { insets: PORTRAIT_INSETS })
      await openDrawer(page)
      const foot = drawer(page).locator('[class*="_foot_"]')
      for (const id of ['planning', 'calculators', 'reports', 'tools']) {
        const header = groupToken(page, id)
        // Tapped where it is: a tap through Playwright's locator would scroll it first.
        await clearOfFoot(header)
        const before = await box(header)
        const footTop = (await box(foot)).y
        const roomBelow = footTop - (before.y + before.height)
        const at = { x: before.x + before.width / 2, y: before.y + before.height / 2 }
        await page.touchscreen.tap(at.x, at.y)
        await expect(header).toHaveAttribute('aria-expanded', 'true')
        const afterOpen = await box(header)
        const firstPage = await box(page.locator(`#rail-group-${id} a`).first())
        if (roomBelow >= 2) {
          expect(afterOpen.y, id).toBe(before.y)
        } else {
          // None of the group's pages were visible above the sticky foot: scroll just enough to
          // show the first page while keeping the header on screen.
          expect(firstPage.y + firstPage.height, id).toBeLessThanOrEqual(footTop + 1)
          expect(afterOpen.y, id).toBeGreaterThanOrEqual(0)
        }
        const closeAt = {
          x: afterOpen.x + afterOpen.width / 2,
          y: afterOpen.y + afterOpen.height / 2,
        }
        await page.touchscreen.tap(closeAt.x, closeAt.y)
        await expect(header).toHaveAttribute('aria-expanded', 'false')
        const afterClose = await box(header)
        expect(afterClose.y, id).toBeGreaterThanOrEqual(0)
        expect(afterClose.y + afterClose.height, id).toBeLessThanOrEqual(footTop + 1)
      }
    })

    test('dims the page under a scrim, holds it inert and still, and moves focus in', async ({
      page,
    }) => {
      await openGate(page, { insets: PORTRAIT_INSETS })
      await page.evaluate(() => {
        window.scrollTo(0, 120)
      })
      const before = await page.evaluate(() => window.scrollY)
      await openDrawer(page)
      await expect(scrim(page)).toBeVisible()
      await expect(scrim(page)).toHaveCSS('opacity', '1')
      expect(await page.locator('main').evaluate((el) => (el as HTMLElement).inert)).toBe(true)
      // Focus on the drawer's first row.
      expect(await isFocused(drawer(page).getByTestId('nav-link-dashboard'))).toBe(true)
      // A press on the page lands on the scrim, and the page does not scroll under a finger.
      const hit = await page.evaluate(() => {
        const el = document.elementFromPoint(350, 400)
        return el?.className.toString() ?? ''
      })
      expect(hit).toContain('_scrim_')
      await page.mouse.wheel(0, 400)
      await page.touchscreen.tap(viewport.width - 10, 600)
      await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
      expect(await page.evaluate(() => window.scrollY)).toBe(before)
      expect(await page.locator('main').evaluate((el) => (el as HTMLElement).inert)).toBe(false)
      // The scrim closed it, and focus went back to the toggle.
      expect(await isFocused(toggle(page))).toBe(true)
    })

    test(`closes on Escape, on the toggle, and on a link, which navigates; focus back to the toggle${viewport.width === 390 ? ' @smoke' : ''}`, async ({
      page,
    }) => {
      await openGate(page, { insets: PORTRAIT_INSETS })
      await openDrawer(page)
      await page.keyboard.press('Escape')
      await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
      expect(await isFocused(toggle(page))).toBe(true)

      await openDrawer(page)
      await toggle(page).tap()
      await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')

      await openDrawer(page)
      await groupToken(page, 'reports').tap()
      await drawer(page).getByTestId('nav-link-tags').tap()
      await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
      await expect(page).toHaveURL(/#tags(?:\?|$)/)
      expect(await isFocused(toggle(page))).toBe(true)
      expect(await page.locator('main').evaluate((el) => (el as HTMLElement).inert)).toBe(false)
    })

    test('closes on one Escape even with a group open, while an open popover closes first', async ({
      page,
    }) => {
      await openGate(page, { insets: PORTRAIT_INSETS })
      await openDrawer(page)
      const header = groupToken(page, 'planning')
      await header.focus()
      await page.keyboard.press('Enter')
      await expect(header).toHaveAttribute('aria-expanded', 'true')
      await page.keyboard.press('Escape')
      await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
      expect(await isFocused(toggle(page))).toBe(true)

      await openDrawer(page)
      await page.getByTestId('profile-dropdown-btn').tap()
      const menu = page.locator('#rail-household')
      await expect(menu).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menu).toHaveCount(0)
      await expect(drawer(page)).toHaveAttribute('data-drawer', 'open')
      await page.keyboard.press('Escape')
      await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
    })

    test('keeps clear of the notch and the home indicator', async ({ page }) => {
      await openGate(page, { insets: PORTRAIT_INSETS })
      await openDrawer(page)
      const head = drawer(page).locator('[class*="_wordmark_"]')
      expect((await box(head)).y).toBeGreaterThanOrEqual(47)
      const chip = await box(page.getByTestId('profile-dropdown-btn'))
      expect(chip.y + chip.height).toBeLessThanOrEqual(viewport.height - 34)
    })

    test('opens the household popover inside the drawer, over it', async ({ page }) => {
      await openGate(page, { insets: PORTRAIT_INSETS })
      await openDrawer(page)
      const chip = page.getByTestId('profile-dropdown-btn')
      await chip.tap()
      const menu = page.locator('#rail-household')
      await expect(menu).toBeVisible()
      await menu.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
      const pop = await box(menu)
      const at = await box(chip)
      const tours = await box(drawer(page).getByTestId('whats-new-btn'))
      const head = await box(drawer(page).locator('[class*="_head_"]'))
      expect(pop.x).toBeGreaterThanOrEqual(0)
      expect(pop.x + pop.width).toBeLessThanOrEqual(304)
      expect(pop.y + pop.height).toBeLessThanOrEqual(at.y)
      // Covers Tours cleanly without a sliver peeking below, and stays at least 8 px below head.
      expect(pop.y + pop.height).toBeGreaterThanOrEqual(tours.y + tours.height - 0.5)
      expect(pop.y).toBeGreaterThanOrEqual(head.y + head.height + 8)
      // The drawer shutting takes it along.
      await page.touchscreen.tap(viewport.width - 10, viewport.height / 2)
      await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
      await expect(menu).toHaveCount(0)
    })
  })
}

test.describe('the drawer and what else can close it', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('closes when a quick entry opens, as from the keyboard', async ({ page }) => {
    await openGate(page, { insets: PORTRAIT_INSETS })
    await openDrawer(page)
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('dialog', { name: 'Quick entry command bar' })).toBeVisible()
    await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
    expect(await page.locator('main').evaluate((el) => (el as HTMLElement).inert)).toBe(false)
  })

  test('closes an open add fan when the drawer opens and keeps the add button under the scrim', async ({
    page,
  }) => {
    await openGate(page, { insets: PORTRAIT_INSETS, hash: 'bills' })
    const addBtn = page.getByTestId('orbit-add-btn')
    await expect(addBtn).toHaveAttribute('aria-haspopup', 'menu', { timeout: 20000 })
    await addBtn.tap()
    await expect(addBtn).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('html')).toHaveCSS('overflow', 'hidden')
    // Closing the fan releases the scroll lock; opening the drawer puts the add button under the scrim.
    await page.keyboard.press('Escape')
    await expect(addBtn).toHaveAttribute('aria-expanded', 'false')
    await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden')
    await openDrawer(page)
    const hit = await addBtn.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return top?.className.toString() ?? ''
    })
    expect(hit).toContain('_scrim_')
  })

  test('closes when the window widens past a phone', async ({ page }) => {
    await openGate(page, { insets: PORTRAIT_INSETS })
    await openDrawer(page)
    await page.setViewportSize({ width: 1280, height: 844 })
    await expect(shell(page)).toHaveAttribute('data-rail', /^(?:rail|captioned|open)$/)
    expect(await page.locator('main').evaluate((el) => (el as HTMLElement).inert)).toBe(false)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
  })
})

test.describe('the drawer under reduced motion', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('does not slide: it is there, or gone', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openGate(page, { insets: PORTRAIT_INSETS })
    await expect(drawer(page)).toHaveCSS('transition-duration', '0s')
    await toggle(page).tap()
    expect((await box(drawer(page))).x).toBe(0)
  })
})

test.describe('the drawer with a safe area on its left', () => {
  test.use({ viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true })

  test('grows by the inset and keeps its rows clear of it', async ({ page }) => {
    await openGate(page)
    await setInsets(page, { left: 44, bottom: 21 })
    await expect(shell(page)).toHaveAttribute('data-rail', 'drawer')
    await openDrawer(page)
    expect((await box(drawer(page))).width).toBe(304 + 44)
    const first = await box(drawer(page).getByTestId('nav-link-dashboard'))
    expect(first.x).toBeGreaterThanOrEqual(44 + 8)
    expect(first.x + first.width).toBeLessThanOrEqual(44 + 304 - 8)
    expect((await box(toggle(page))).x).toBeGreaterThanOrEqual(44)
  })
})

test.describe('the drawer while the rail is on its way', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('asks for the rail as the app starts, before the toggle is pressed', async ({ page }) => {
    const asked: string[] = []
    page.on('request', (request) => {
      if (RAIL_MODULE.test(request.url())) asked.push(request.url())
    })
    await openGate(page)
    await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
    expect(asked.length).toBeGreaterThan(0)
  })

  test('opens on its placeholder, focus in it, and hands focus to the first row when the rail comes', async ({
    page,
  }) => {
    const slow = holdBack()
    await page.route(RAIL_MODULE, async (route) => {
      await slow.wait(route.request().url())
      await route.continue()
    })
    await openGate(page)
    const held = page.getByTestId('rail-placeholder')
    await expect(held).toHaveAttribute('data-drawer', 'shut')
    await toggle(page).tap()
    await expect(held).toHaveAttribute('data-drawer', 'open')
    await expect.poll(async () => (await box(held)).x).toBe(0)
    expect((await box(held)).width).toBe(304)
    await expect(held).toHaveAttribute('aria-busy', 'true')
    expect(await isFocused(held)).toBe(true)
    slow.release()
    await expect(drawer(page)).toHaveAttribute('data-drawer', 'open')
    await expect.poll(() => isFocused(drawer(page).getByTestId('nav-link-dashboard'))).toBe(true)
  })

  test('takes no focus when the rail comes while it is shut', async ({ page }) => {
    const slow = holdBack()
    await page.route(RAIL_MODULE, async (route) => {
      await slow.wait(route.request().url())
      await route.continue()
    })
    await openGate(page)
    await toggle(page).tap()
    await expect(page.getByTestId('rail-placeholder')).toHaveAttribute('data-drawer', 'open')
    await toggle(page).tap()
    await expect(page.getByTestId('rail-placeholder')).toHaveAttribute('data-drawer', 'shut')
    expect(await isFocused(toggle(page))).toBe(true)
    slow.release()
    await expect(drawer(page)).toHaveAttribute('data-drawer', 'shut')
    expect(await isFocused(toggle(page))).toBe(true)
  })

  test('shows the failed column with Reload when the rail does not load', async ({ page }) => {
    await page.route(RAIL_MODULE, (route) => route.abort())
    await openGate(page)
    const failed = page.getByTestId('rail-failed')
    await expect(failed).toBeAttached({ timeout: 30000 })
    await expect(failed).toHaveAttribute('data-drawer', 'shut')
    await toggle(page).tap()
    await expect(failed).toHaveAttribute('data-drawer', 'open')
    await expect(failed).toContainText('The menu did not load.')
    const reload = failed.getByRole('button', { name: 'Reload', exact: true })
    expect((await box(reload)).height).toBe(44)
    expect(await isFocused(reload)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(failed).toHaveAttribute('data-drawer', 'shut')
    expect(await isFocused(toggle(page))).toBe(true)
  })
})
