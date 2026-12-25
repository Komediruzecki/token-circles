import { expect, test } from '@playwright/test'
import { atRest, E2E_BASE, gotoServerless } from '../test-helpers'
import { openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { Locator, Page } from '@playwright/test'

/**
 * A choice of a few stands on one track (styles/materials.css: .tc-track), and one plate lies under the
 * word that is chosen: exactly under it, on every switcher of a page and in a dialog, on a phone whose
 * strip is scrolled too. It slides there on a tap, and is simply there with reduced motion.
 */

const SIZES = [
  { name: 'desktop', viewport: { width: 1280, height: 800 } },
  { name: 'phone', viewport: { width: 390, height: 844 } },
] as const

/** How far the plate's four edges lie from the chosen word's, for every track in sight with a choice. */
function plates(scope: Page | Locator) {
  return scope.locator('.tc-track:visible').evaluateAll((tracks) =>
    tracks.flatMap((track) => {
      const chosen = [
        // What a screen reader is told is chosen, whatever class it wears.
        ...track.querySelectorAll<HTMLElement>(
          "[aria-selected='true'], [aria-pressed='true'], [aria-checked='true'], label:has(:checked)"
        ),
      ]
      if (!chosen.length) return []
      const plate = window.getComputedStyle(track, '::before')
      const [left, top, width, height] = [plate.left, plate.top, plate.width, plate.height].map(
        parseFloat
      )
      const [word] = chosen
      return [
        {
          words: chosen.map((el) => el.textContent!.trim()),
          paint: plate.backgroundColor,
          own: window.getComputedStyle(word!).backgroundColor,
          off: Math.max(
            Math.abs(left! - word!.offsetLeft),
            Math.abs(top! - word!.offsetTop),
            Math.abs(width! - word!.offsetWidth),
            Math.abs(height! - word!.offsetHeight)
          ),
        },
      ]
    })
  )
}

async function eachLiesUnderItsWord(scope: Page | Locator, what: string) {
  // A word that gets its font or its count a little later takes the plate along, which slides after it.
  await expect
    .poll(async () => Math.max(...(await plates(scope)).map(({ off }) => off)), {
      message: `${what}: the plate comes to lie under its word`,
    })
    .toBeLessThanOrEqual(1)
  const found = await plates(scope)
  expect(found.length, `${what} has a switcher`).toBeGreaterThan(0)
  for (const { words, off, own, paint } of found) {
    expect(words, `${what}: one word is chosen`).toHaveLength(1)
    expect(off, `${what}: the plate under ${words[0]}`).toBeLessThanOrEqual(1)
    expect(own, `${what}: ${words[0]} paints no second plate`).toBe('rgba(0, 0, 0, 0)')
    expect(paint, `${what}: the plate is painted`).not.toBe('rgba(0, 0, 0, 0)')
  }
}

for (const { name, viewport } of SIZES) {
  test.describe(`the plate under what is chosen, on a ${name}`, () => {
    test.use({ viewport })

    test('lies under the chosen word on every page with a switcher', async ({ page }) => {
      await openGate(page, { theme: 'dark' })
      await waitForApp(page, 'dashboard')
      await eachLiesUnderItsWord(page, 'Dashboard')
      // The last view: on a phone the strip has to scroll to it.
      const last = page.getByTestId('dashboard-focus-list').getByRole('tab').last()
      await last.click()
      await expect(last).toHaveAttribute('aria-selected', 'true')
      await atRest(page)
      await eachLiesUnderItsWord(page, 'the last view of the Dashboard')
      await waitForApp(page, 'bills')
      await eachLiesUnderItsWord(page, 'Bills')
      await page.goto(`${E2E_BASE}/#import`)
      await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 30000 })
      await eachLiesUnderItsWord(page, 'Import')
    })

    test('lies under the chosen word in the quick entry', async ({ page }) => {
      await openGate(page, { theme: 'dark' })
      await waitForApp(page, 'dashboard')
      await page.keyboard.press('Control+k')
      const entry = page.getByRole('dialog', { name: 'Quick entry command bar' })
      await expect(entry).toBeVisible()
      await page.keyboard.type('coffee 4.50')
      await expect(entry.locator('.tc-track')).toBeVisible()
      await atRest(page)
      await eachLiesUnderItsWord(entry, 'Quick entry')
    })

    test('slides from Expense to Income in the colour of the main action', async ({ page }) => {
      await openGate(page, { theme: 'dark' })
      await waitForApp(page, 'dashboard')
      await orbitAdd(page).click()
      const sheet = page.getByRole('dialog', { name: 'Add transaction' })
      await expect(sheet).toBeVisible()
      await atRest(page)
      await eachLiesUnderItsWord(sheet, 'Add transaction')
      const [{ paint }] = await plates(sheet)
      const action = await page.evaluate(() => {
        const probe = document.body.appendChild(document.createElement('i'))
        probe.style.color = 'var(--action)'
        const colour = window.getComputedStyle(probe).color
        probe.remove()
        return colour
      })
      expect(paint).toBe(action)
      const track = sheet.locator('.tc-track')
      const moving = await track.evaluate((el) => {
        const [, income] = el.querySelectorAll('button')
        income!.click()
        return el
          .getAnimations({ subtree: true })
          .filter((a) => (a.effect as KeyframeEffect).pseudoElement === '::before').length
      })
      expect(moving, 'the plate is on its way').toBeGreaterThan(0)
      await atRest(page)
      const [there] = await plates(sheet)
      expect(there!.words).toEqual(['Income'])
      expect(there!.off).toBeLessThanOrEqual(1)
    })
  })
}

test.describe('the plate with reduced motion', () => {
  test.use({ viewport: SIZES[1].viewport, contextOptions: { reducedMotion: 'reduce' } })

  test('is under the new word at once', async ({ page }) => {
    await openGate(page, { theme: 'dark' })
    await waitForApp(page, 'dashboard')
    await orbitAdd(page).click()
    const sheet = page.getByRole('dialog', { name: 'Add transaction' })
    await expect(sheet).toBeVisible()
    await sheet.locator('.tc-track').evaluate((el) => {
      el.querySelectorAll('button')[1]!.click()
    })
    await eachLiesUnderItsWord(sheet, 'Add transaction')
  })
})

test.describe('chips on a phone', () => {
  test.use({ viewport: SIZES[1].viewport, hasTouch: true, isMobile: true })

  test('are a finger tall, drawn 32 px high, and never lie over one another', async ({ page }) => {
    await gotoServerless(page, 'bills', 'bills-header')
    await expect(page.locator('main .tc-pill:visible').first()).toBeVisible()
    const chips = await page.locator('main .tc-pill:visible').evaluateAll((all) =>
      all.map((el) => {
        const { left, right, top, bottom } = el.getBoundingClientRect()
        const { borderTopWidth, borderBottomWidth, backgroundClip } = window.getComputedStyle(el)
        const drawn = bottom - top - parseFloat(borderTopWidth) - parseFloat(borderBottomWidth)
        return { left, right, top, bottom, drawn, backgroundClip, words: el.textContent!.trim() }
      })
    )
    expect(chips.length).toBeGreaterThan(1)
    for (const [i, one] of chips.entries()) {
      expect(one.bottom - one.top, one.words).toBeGreaterThanOrEqual(44)
      expect(one.drawn, one.words).toBeCloseTo(32, 0)
      expect(one.backgroundClip, one.words).toBe('padding-box')
      const under = chips
        .slice(i + 1)
        .filter(
          (two) =>
            Math.min(one.right, two.right) - Math.max(one.left, two.left) > 0.5 &&
            Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top) > 0.5
        )
      expect(
        under.map(({ words }) => words),
        one.words
      ).toEqual([])
    }
  })
})
