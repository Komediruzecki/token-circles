/**
 * The quick entry's orb: the amount and the step label sit inside the ring, clear of it, on every
 * step and at every width, however long the amount.
 *
 * Reported 2026-12-17 from a tablet in landscape, dark theme: "CONFIRM · 3/3" under "€50.00" ran
 * into the ring at both ends. The label was 8 px on one line, under the 12 px floor in DESIGN.md.
 *
 * The check reads the page as drawn and knows nothing of the markup: the ring is the circle in the
 * orb's SVG, its inner edge is the circle's radius less half the thicker stroke, and every piece of
 * text in the orb is boxed by a Range over its text node. Each box's four corners must lie inside
 * the inner edge with CLEAR px to spare.
 */
import { expect, test } from '@playwright/test'
import { aSpaceIn } from './circles-fixture'
import { E2E_BASE } from './e2e-constants'
import { openQuickEntry } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

/** Space a text box keeps from the ring's inner edge, in CSS px. */
const CLEAR = 5
/** DESIGN.md: nothing smaller than 12 px. */
const MIN_TEXT_PX = 12

const WIDTHS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
]

interface OrbText {
  text: string
  fontPx: number
  /** How far the box's farthest corner sits inside the ring's inner edge; negative is outside. */
  room: number
}

/** Every piece of text in the orb, with the room its box has inside the ring. */
async function orbTexts(dialog: Locator): Promise<OrbText[]> {
  const ring = dialog.locator('svg:has(circle)').first()
  await expect(ring).toBeVisible()
  return ring.evaluate((svg) => {
    const circles = [...svg.querySelectorAll('circle')]
    const box = circles[0].getBoundingClientRect()
    const scale = box.width / (2 * Number(circles[0].getAttribute('r')))
    const stroke = Math.max(...circles.map((c) => Number(c.getAttribute('stroke-width') || 0)))
    const cx = box.left + box.width / 2
    const cy = box.top + box.height / 2
    const inner = box.width / 2 - (stroke * scale) / 2
    const out: { text: string; fontPx: number; room: number }[] = []
    const walker = document.createTreeWalker(svg.parentElement!, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim() || n.parentElement?.closest('svg')) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      for (const r of range.getClientRects()) {
        const far = Math.max(
          ...[
            [r.left, r.top],
            [r.right, r.top],
            [r.left, r.bottom],
            [r.right, r.bottom],
          ].map(([x, y]) => Math.hypot(x - cx, y - cy))
        )
        out.push({
          text: n.textContent.trim(),
          fontPx: parseFloat(getComputedStyle(n.parentElement!).fontSize),
          room: inner - far,
        })
      }
    }
    return out
  })
}

async function expectOrbFits(dialog: Locator, where: string): Promise<void> {
  const texts = await orbTexts(dialog)
  expect(texts.length, `${where}: text in the orb`).toBeGreaterThan(1)
  for (const t of texts) {
    expect(t.fontPx, `${where}: "${t.text}" is at least ${MIN_TEXT_PX} px`).toBeGreaterThanOrEqual(
      MIN_TEXT_PX
    )
    expect(
      t.room,
      `${where}: "${t.text}" clears the ring by ${CLEAR} px (has ${t.room.toFixed(1)})`
    ).toBeGreaterThanOrEqual(CLEAR)
  }
}

/** The sheet slides and scales in; measure once it has stopped. */
async function settled(dialog: Locator): Promise<void> {
  await expect
    .poll(() => dialog.evaluate((el) => getComputedStyle(el).transform))
    .toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/)
}

async function open(
  page: Page,
  opts: { theme: 'light' | 'dark'; currency?: string }
): Promise<Locator> {
  await page.addInitScript((theme) => {
    localStorage.setItem('finance-theme', theme)
  }, opts.theme)
  // In a space of its own: the signed-in account is shared with the other specs.
  if (opts.currency) await aSpaceIn(page, opts.currency)
  await page.goto(`${E2E_BASE}/#transactions`)
  await expect(page.locator('html')).toHaveAttribute('data-theme', opts.theme, { timeout: 30_000 })
  const dialog = await openQuickEntry(page)
  await settled(dialog)
  return dialog
}

async function typeAmount(page: Page, digits: string): Promise<void> {
  for (const d of digits) await page.keyboard.press(d === '.' ? 'Period' : d)
}

/** Walk the three steps with `amount` typed, checking the orb on each. */
async function walkSteps(page: Page, dialog: Locator, amount: string, where: string) {
  const amountPx = async () =>
    (await orbTexts(dialog)).find(({ text }) => /\d{2}/.test(text))!.fontPx
  await typeAmount(page, amount)
  await expectOrbFits(dialog, `${where}, step 1, ${amount}`)
  const typed = await amountPx()
  // Next, and at the end Add, stand in one place: a thumb never has to look for them. A window too low
  // for the dialog scrolls it, and then there is no such place.
  const holds = page.viewportSize()!.height >= 600
  const middle = async () => {
    const at = (await dialog.getByRole('button', { name: /^(Next|Add)/ }).boundingBox())!
    return at.y + at.height / 2
  }
  const place = await middle()
  const keepsItsPlace = async (what: string) => {
    if (holds) expect(Math.abs((await middle()) - place), `${where}: ${what}`).toBeLessThan(1.5)
  }
  await dialog.getByRole('button', { name: 'Next' }).click()
  await expect(dialog.getByTestId('orbit-category').first()).toBeVisible({ timeout: 15_000 })
  await expectOrbFits(dialog, `${where}, step 2, ${amount}`)
  expect(await amountPx(), `${where}: ${amount} keeps its size on step 2`).toBe(typed)
  await keepsItsPlace('Next keeps its place on step 2')
  await dialog.getByTestId('orbit-category').first().click()
  await expect(dialog.locator('input[type="date"]')).toBeVisible()
  await expectOrbFits(dialog, `${where}, step 3, ${amount}`)
  expect(await amountPx(), `${where}: ${amount} keeps its size on step 3`).toBe(typed)
  await keepsItsPlace('Add stands where Next stood')
}

for (const theme of ['dark', 'light'] as const) {
  for (const size of WIDTHS) {
    test(`the orb's text clears the ring at ${size.width} px, ${theme}`, async ({ page }) => {
      await page.setViewportSize(size)
      const dialog = await open(page, { theme })
      const where = `${size.width} px ${theme}`

      // Nothing typed yet, then an amount that grows a digit at a time to the keypad's limit.
      await expectOrbFits(dialog, `${where}, step 1, empty`)
      let typed = ''
      for (const d of '123456789.99') {
        typed += d
        await typeAmount(page, d)
        await expectOrbFits(dialog, `${where}, step 1, ${typed}`)
      }
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()

      for (const amount of ['50', '123456.78', '999999999.99']) {
        const again = await openQuickEntry(page)
        await settled(again)
        await walkSteps(page, again, amount, where)
        await page.keyboard.press('Escape')
        await expect(again).toBeHidden()
      }
    })
  }
}

test.describe('other currencies and locales', () => {
  for (const { currency, sign, locale } of [
    { currency: 'CHF', sign: 'CHF', locale: 'en-US' },
    { currency: 'EUR', sign: '€', locale: 'de-DE' },
    { currency: 'BRL', sign: 'R$', locale: 'pt-BR' },
    { currency: 'INR', sign: '₹', locale: 'en-IN' },
  ]) {
    test.describe(`${currency} in ${locale}`, () => {
      test.use({ locale })
      for (const size of [WIDTHS[0], WIDTHS[3]]) {
        test(`at ${size.width} px`, async ({ page }) => {
          await page.setViewportSize(size)
          const dialog = await open(page, { theme: 'dark', currency })
          await walkSteps(page, dialog, '999999999.99', `${currency} ${locale} ${size.width} px`)
          // The last step has the amount in full.
          await expect(dialog).toContainText(sign)
        })
      }
    })
  }
})

test.describe('at 200% zoom', () => {
  // Page zoom: the 1024 x 768 tablet and a 1280 x 800 laptop with every CSS pixel drawn twice.
  for (const size of [
    { width: 512, height: 384 },
    { width: 640, height: 400 },
  ]) {
    test.describe(`${size.width * 2} px`, () => {
      test.use({ viewport: size, deviceScaleFactor: 2 })
      test('the orb still fits', async ({ page }) => {
        const dialog = await open(page, { theme: 'dark' })
        await walkSteps(page, dialog, '123456.78', `200% of ${size.width * 2} px`)
      })
    })
  }
})
