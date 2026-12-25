import { expect, test } from '@playwright/test'
import { fanSettled, openGate, orbitAdd, waitForApp } from './orbit-add-helpers'
import type { Page } from '@playwright/test'

/**
 * The add button's menu on a 360 px phone, on the pages with adds of their own: every word is drawn
 * whole, every choice is a finger's target 12 px inside the screen, and none touches another or the
 * button. And a finger can slide from the button to a choice and let go there.
 *
 * Signed in as the fixture account.
 */

const PAGES = [
  { route: 'people', ready: 'people-header' },
  { route: 'accounts', ready: 'accounts-header' },
  { route: 'bills', ready: 'bills-header' },
]

const fan = (page: Page) => page.getByRole('menu', { name: 'Add' })

interface Part {
  name: string
  word: string
  cut: number
  box: { left: number; top: number; right: number; bottom: number }
}

async function openFan(page: Page, route: string, ready: string): Promise<Part[]> {
  await openGate(page)
  await waitForApp(page, route, ready)
  await orbitAdd(page).click()
  await expect(fan(page)).toBeVisible()
  await fanSettled(page)
  return fan(page).evaluate((menu) =>
    [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => {
      const word = item.querySelector<HTMLElement>('[data-label]')!
      const { left, top, right, bottom } = item.getBoundingClientRect()
      return {
        name: item.getAttribute('aria-label') ?? word.textContent!.trim(),
        word: word.textContent!.trim(),
        // How much of it does not fit: 0 when it is drawn whole.
        cut: Math.max(item.scrollWidth - item.clientWidth, item.scrollHeight - item.clientHeight),
        box: { left, top, right, bottom },
      }
    })
  )
}

const meet = (a: Part['box'], b: Part['box']) =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5

test.describe('the add fan at 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true })

  for (const { route, ready } of PAGES) {
    test(`on ${route}, every word is whole and every choice on the screen`, async ({ page }) => {
      const parts = await openFan(page, route, ready)
      expect(parts.length).toBeGreaterThanOrEqual(2)
      expect(parts.map((p) => p.name)).toContain('Transaction')
      const button = (await orbitAdd(page).boundingBox())!
      for (const [i, { box, cut, name, word }] of parts.entries()) {
        // Its name holds the word on it, so asking for it by voice finds it.
        expect(name.toLowerCase()).toContain(word.toLowerCase())
        expect(cut, `"${word}" is cut short`).toBeLessThanOrEqual(0)
        expect(box.left, `"${word}" stays 12 px inside the screen`).toBeGreaterThanOrEqual(12)
        expect(box.right).toBeLessThanOrEqual(360)
        expect(box.right - box.left).toBeGreaterThanOrEqual(44)
        expect(box.bottom - box.top).toBeGreaterThanOrEqual(44)
        const plus = {
          left: button.x,
          top: button.y,
          right: button.x + button.width,
          bottom: button.y + button.height,
        }
        expect(meet(box, plus), `${word} and the button`).toBe(false)
        for (const other of parts.slice(i + 1)) {
          expect(meet(box, other.box), `${word} and ${other.word}`).toBe(false)
        }
      }
      if (route === 'people') {
        await page.screenshot({
          path: process.env.ADD_FAN_SHOT ?? test.info().outputPath('add-fan-360.png'),
        })
      }
    })
  }
})

test.describe('the add fan at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('stands its choices round the button, all as far from it', async ({ page }) => {
    const parts = await openFan(page, 'bills', 'bills-header')
    const button = (await orbitAdd(page).boundingBox())!
    const far = parts.map(({ box }) =>
      Math.hypot(
        (box.left + box.right) / 2 - button.x - button.width / 2,
        (box.top + box.bottom) / 2 - button.y - button.height / 2
      )
    )
    for (const one of far) expect(one).toBeCloseTo(far[0], 0)
  })

  test('takes a press that slides to a choice and lets go there', async ({ page }) => {
    await openGate(page)
    await waitForApp(page, 'bills', 'bills-header')
    const button = (await orbitAdd(page).boundingBox())!
    const [x, y] = [button.x + button.width / 2, button.y + button.height / 2]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await expect(fan(page)).toBeVisible()
    await page.mouse.move(x - 40, y - 40, { steps: 4 })
    await page.mouse.up()
    await expect(page.getByTestId('bill-modal-title')).toHaveText('Add Subscription')
    await expect(fan(page)).toHaveCount(0)
  })
})
