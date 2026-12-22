/**
 * The sliders' scales: driven with the keyboard, a mouse and a finger, at a phone's width and a
 * desktop's.
 *
 * Found on an iPhone: the retirement calculator's monthly contribution went up by a few hundred,
 * then a few thousand, and past about 70% of its travel raced through 10,000 to 100,000. Its
 * maximum was worked out from its own value (1.5 times it), so every step of a drag past two
 * thirds raised the maximum under the finger, and the next step went further. The emergency fund
 * and the home price did the same. Each slider now has a fixed scale with fine steps where most
 * people are, and the field beside it takes anything larger.
 *
 * Local-first, on the demo the app seeds. Every amount here is invented.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

const VIEWPORTS = [
  { name: 'phone 360x800', viewport: { width: 360, height: 800 }, touch: true },
  { name: 'phone 390x655', viewport: { width: 390, height: 655 }, touch: true },
  { name: 'desktop 1280x800', viewport: { width: 1280, height: 800 }, touch: false },
]

/** The setup wizard can open over local-first's demo: leave it each time it shows up. */
async function leaveOnboarding(page: Page): Promise<void> {
  await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
    await page.getByTestId('onboarding-skip').click()
    const confirm = page.getByTestId('confirm-accept')
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click()
  })
}

/** A number as a field or a sentence writes it: "€4,950" and "4950" are both 4950. */
function amount(text: string): number {
  const match = /-?[\d,]+(\.\d+)?/.exec(text)
  if (!match) throw new Error(`no amount in "${text}"`)
  return Number(match[0].replace(/,/g, ''))
}

async function openRetirement(page: Page): Promise<void> {
  await leaveOnboarding(page)
  await gotoServerless(page, 'retirement', 'retirement-header')
  await page.getByTestId('retirement-mode-simple').click()
  await expect(contributionSlider(page)).toBeVisible({ timeout: 30_000 })
}

const contributionSlider = (page: Page): Locator =>
  page.getByRole('slider', { name: /^Monthly contribution/ })

/** The plan's monthly contribution, as the assumptions card's sentence states it. */
async function contribution(page: Page): Promise<number> {
  const text = await page.getByTestId('retirement-assumptions').locator('p').first().innerText()
  const match = /and (\S+) in monthly savings/.exec(text)
  if (!match) throw new Error(`no monthly savings in "${text}"`)
  return amount(match[1]!)
}

/** A calculator's value, from the number field beside its slider. */
async function fieldValue(page: Page, testId: string): Promise<number> {
  return amount(await page.getByTestId(testId).inputValue())
}

/** Focus the slider and press keys on it. */
async function press(slider: Locator, ...keys: string[]): Promise<void> {
  await slider.focus()
  for (const key of keys) await slider.press(key)
}

/** The x of a fraction of the slider's travel, and the y of its middle. */
async function pointOn(slider: Locator, fraction: number): Promise<{ x: number; y: number }> {
  await slider.scrollIntoViewIfNeeded()
  const box = (await slider.boundingBox())!
  return { x: box.x + box.width * fraction, y: box.y + box.height / 2 }
}

/**
 * Drag from one fraction of the travel to another in small steps, then hold there with a
 * fingertip's jitter, as a person does. A maximum that grows with the value runs away during
 * the hold.
 */
async function drag(
  page: Page,
  slider: Locator,
  from: number,
  to: number,
  touch: boolean
): Promise<void> {
  const start = await pointOn(slider, from)
  const end = await pointOn(slider, to)
  const path: Array<{ x: number; y: number }> = []
  for (let i = 1; i <= 20; i++) path.push({ x: start.x + ((end.x - start.x) * i) / 20, y: end.y })
  for (let i = 0; i < 8; i++) path.push({ x: end.x + (i % 2 === 0 ? 0.6 : -0.6), y: end.y })

  if (!touch) {
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    for (const p of path) await page.mouse.move(p.x, p.y)
    await page.mouse.up()
    return
  }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: start.x, y: start.y }],
  })
  for (const p of path) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [p] })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

/** A vertical swipe that starts on the slider. */
async function swipeUp(page: Page, slider: Locator): Promise<void> {
  const at = await pointOn(slider, 0.5)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
  for (let i = 1; i <= 12; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: at.x, y: at.y - i * 15 }],
    })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

const scrollY = (page: Page): Promise<number> => page.evaluate(() => window.scrollY)

/** The money scale's steps: 10 up to 500, 25 up to 2,000, 50 up to 5,000. */
function onSavingStep(value: number): boolean {
  if (value <= 500) return value % 10 === 0
  if (value <= 2000) return value % 25 === 0
  return value % 50 === 0
}

/** Every slider on the page is a fingertip's target that leaves vertical swipes to the page. */
async function touchTargets(page: Page) {
  return page.locator('input[type="range"]').evaluateAll((sliders) =>
    sliders
      .filter((s) => (s as HTMLElement).offsetParent !== null)
      .map((s) => {
        const style = getComputedStyle(s)
        // getComputedStyle does not read a slider thumb's pseudo-element, so take the width from
        // the last thumb rule that applies to this slider, in a media query that matches now.
        let thumb = Number.NaN
        const visit = (rules: CSSRuleList) => {
          for (const rule of Array.from(rules)) {
            if (rule instanceof CSSMediaRule) {
              if (matchMedia(rule.conditionText).matches) visit(rule.cssRules)
            } else if (rule instanceof CSSStyleRule) {
              const sel = rule.selectorText
              if (!sel.includes('::-webkit-slider-thumb') || !rule.style.width) continue
              const own = sel.split(',').some((part) => {
                const base = part.replace('::-webkit-slider-thumb', '').trim()
                try {
                  return base !== '' && s.matches(base)
                } catch {
                  return false
                }
              })
              if (own) thumb = Number.parseFloat(rule.style.width)
            }
          }
        }
        for (const sheet of Array.from(document.styleSheets)) {
          try {
            visit(sheet.cssRules)
          } catch {
            // A stylesheet from another origin cannot be read; the app's are its own.
          }
        }
        return {
          name: s.getAttribute('aria-label') ?? s.id,
          height: s.getBoundingClientRect().height,
          touchAction: style.touchAction,
          thumb,
        }
      })
  )
}

/** Each calculator slider: its first value, the one a step above it, and its last. */
const CALCULATORS = [
  {
    route: 'compound',
    ready: 'compound-monthly-slider',
    rows: [
      {
        slider: 'compound-monthly-slider',
        field: 'compound-monthly-input',
        home: 0,
        next: 10,
        end: 5000,
      },
      {
        slider: 'compound-principal-slider',
        field: 'compound-principal-input',
        home: 0,
        next: 100,
        end: 100000,
      },
    ],
  },
  {
    route: 'emergency',
    ready: 'emergency-spend-slider',
    rows: [
      {
        slider: 'emergency-spend-slider',
        field: 'emergency-spend-input',
        home: 0,
        next: 25,
        end: 10000,
      },
      {
        slider: 'emergency-cash-slider',
        field: 'emergency-cash-input',
        home: 0,
        next: 50,
        end: 60000,
      },
      {
        slider: 'emergency-topup-slider',
        field: 'emergency-topup-input',
        home: 0,
        next: 10,
        end: 5000,
      },
    ],
  },
  {
    route: 'rentBuy',
    ready: 'home-price-slider',
    rows: [
      {
        slider: 'home-price-slider',
        field: 'home-price-input',
        home: 50000,
        next: 55000,
        end: 2000000,
      },
      {
        slider: 'down-payment-slider',
        field: 'down-payment-input',
        home: 0,
        next: 1000,
        end: 1000000,
      },
    ],
  },
  {
    route: 'carCosts',
    ready: 'car-worth-slider',
    rows: [
      { slider: 'car-worth-slider', field: 'car-worth', home: 0, next: 250, end: 60000 },
      { slider: 'car-km-slider', field: 'car-km', home: 1000, next: 1500, end: 50000 },
    ],
  },
]

for (const { name, viewport, touch } of VIEWPORTS) {
  test.describe(`Slider scales at ${name}`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch })

    test('the retirement contribution takes even steps from the keyboard', async ({ page }) => {
      await openRetirement(page)
      const slider = contributionSlider(page)

      await press(slider, 'Home')
      expect(await contribution(page)).toBe(0)
      await press(slider, 'ArrowRight')
      expect(await contribution(page)).toBe(10)
      for (let i = 0; i < 49; i++) await slider.press('ArrowRight')
      expect(await contribution(page)).toBe(500)
      await slider.press('ArrowRight')
      expect(await contribution(page)).toBe(525)
      await slider.press('PageUp')
      expect(await contribution(page)).toBe(750)
      await slider.press('PageDown')
      expect(await contribution(page)).toBe(500)
      await slider.press('PageDown')
      expect(await contribution(page)).toBe(400)
      await slider.press('End')
      expect(await contribution(page)).toBe(5000)
      await slider.press('ArrowLeft')
      expect(await contribution(page)).toBe(4950)
      await expect(slider).toHaveAttribute('aria-valuetext', /4,950/)
    })

    test('a drag on the retirement contribution stays on its scale', async ({ page }) => {
      await openRetirement(page)
      const slider = contributionSlider(page)
      const before = await scrollY(page)

      await drag(page, slider, 0.05, 0.8, touch)
      const value = await contribution(page)
      expect(value).toBeGreaterThanOrEqual(2500)
      expect(value).toBeLessThanOrEqual(4000)
      expect(onSavingStep(value)).toBe(true)
      if (touch) expect(await scrollY(page)).toBe(before)

      await drag(page, slider, 0.8, 0.2, touch)
      const low = await contribution(page)
      expect(low).toBeGreaterThan(0)
      expect(low).toBeLessThanOrEqual(500)
      expect(low % 10).toBe(0)
    })

    test('a typed contribution above the scale stays as typed, the thumb at the end', async ({
      page,
    }) => {
      await openRetirement(page)
      const field = page.getByTestId('retirement-input-contribution')
      const slider = contributionSlider(page)

      await field.fill('12000')
      await field.blur()
      expect(await contribution(page)).toBe(12000)
      await expect(field).toHaveValue('12000')
      expect(await slider.evaluate((s: HTMLInputElement) => s.value)).toBe(
        await slider.evaluate((s: HTMLInputElement) => s.max)
      )
      await expect(slider).toHaveAttribute('aria-valuetext', /12,000/)

      await press(slider, 'ArrowLeft')
      expect(await contribution(page)).toBe(4950)
    })

    test('the calculators take even steps from the keyboard', async ({ page }) => {
      await leaveOnboarding(page)
      for (const c of CALCULATORS) {
        await gotoServerless(page, c.route, c.ready)
        for (const row of c.rows) {
          const slider = page.getByTestId(row.slider)
          await press(slider, 'Home')
          expect.soft(await fieldValue(page, row.field), `${row.slider} Home`).toBe(row.home)
          await slider.press('ArrowRight')
          expect.soft(await fieldValue(page, row.field), `${row.slider} ArrowRight`).toBe(row.next)
          await slider.press('End')
          expect.soft(await fieldValue(page, row.field), `${row.slider} End`).toBe(row.end)
        }
      }
    })

    test('a drag held near the end of a calculator slider stays inside its scale', async ({
      page,
    }) => {
      await leaveOnboarding(page)
      for (const c of CALCULATORS) {
        await gotoServerless(page, c.route, c.ready)
        for (const row of c.rows) {
          const slider = page.getByTestId(row.slider)
          // A page still arriving takes no finger, so drag until the value follows it.
          await expect(async () => {
            await press(slider, 'Home')
            await drag(page, slider, 0.1, 0.85, touch)
            const value = await fieldValue(page, row.field)
            expect(value, `${row.slider} after a drag to 85%`).toBeGreaterThan(row.next)
            expect(value, `${row.slider} after a drag to 85%`).toBeLessThanOrEqual(row.end)
          }).toPass({ timeout: 20_000 })
        }
      }
    })

    test('a typed calculator value above the scale stays as typed', async ({ page }) => {
      await leaveOnboarding(page)
      await gotoServerless(page, 'compound', 'compound-monthly-slider')
      const field = page.getByTestId('compound-monthly-input')
      const slider = page.getByTestId('compound-monthly-slider')
      await field.fill('12000')
      await expect(field).toHaveValue('12000')
      expect(await slider.evaluate((s: HTMLInputElement) => s.value)).toBe(
        await slider.evaluate((s: HTMLInputElement) => s.max)
      )
      await expect(slider).toHaveAttribute('aria-valuetext', /12,000/)
    })

    if (touch) {
      test('every slider is a 44 px target that leaves vertical swipes to the page', async ({
        page,
      }) => {
        await leaveOnboarding(page)
        for (const [route, ready] of [
          ['retirement', 'retirement-header'],
          ['compound', 'compound-monthly-slider'],
          ['emergency', 'emergency-spend-slider'],
          ['rentBuy', 'home-price-slider'],
          ['carCosts', 'car-worth-slider'],
        ] as const) {
          await gotoServerless(page, route, ready)
          if (route === 'retirement') await page.getByTestId('retirement-mode-simple').click()
          await expect(page.locator('input[type="range"]:visible').first()).toBeVisible({
            timeout: 30_000,
          })
          const targets = await touchTargets(page)
          expect(targets.length, route).toBeGreaterThan(0)
          for (const t of targets) {
            expect.soft(t.height, `${route} ${t.name} height`).toBeGreaterThanOrEqual(44)
            expect.soft(t.touchAction, `${route} ${t.name} touch-action`).toBe('pan-y')
            expect.soft(t.thumb, `${route} ${t.name} thumb`).toBeGreaterThanOrEqual(24)
          }
        }

        // A vertical swipe that starts on a slider still scrolls the page.
        await gotoServerless(page, 'retirement', 'retirement-header')
        await page.getByTestId('retirement-mode-simple').click()
        // The contribution's field sits beside its label, inside the card, a 44 px target.
        const fit = await page.getByTestId('retirement-input-contribution').evaluate((input) => {
          const wrap = input.parentElement!.getBoundingClientRect()
          const card = input.closest('section')!.getBoundingClientRect()
          const label = input.closest('[class*="sliderField"]')!.querySelector('label')!
          return {
            past: wrap.right - card.right,
            height: input.getBoundingClientRect().height,
            labelLines: Math.round(label.getBoundingClientRect().height / 16),
            sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          }
        })
        expect(fit.past).toBeLessThanOrEqual(-12)
        expect(fit.height).toBeGreaterThanOrEqual(44)
        expect(fit.labelLines).toBe(1)
        expect(fit.sideways).toBe(0)

        const slider = page.getByTestId('retirement-input-return')
        await slider.scrollIntoViewIfNeeded()
        const top = await scrollY(page)
        const before = await slider.inputValue()
        await swipeUp(page, slider)
        await expect.poll(() => scrollY(page)).toBeGreaterThan(top + 50)
        expect(await slider.inputValue()).toBe(before)
      })
    }
  })
}
