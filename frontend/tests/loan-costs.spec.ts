/**
 * Costs, a loan's advanced view: the insurance policies and one-off fees are added, changed and
 * removed on the tab; what the loan costs and its effective rate (EKS) follow them; and each extra
 * payment says what it saves. Every sum has an "i" that says what it is made of.
 *
 * Invented loan, as in frontend/src/core/__tests__/loanCosts.test.ts (independent reference): 100,000
 * at 3 % over 120 months with 30,000 left for the last installment, paid out on 8 January 2040,
 * first payment 15 February 2040, and 5,000 more on 27 March 2040. With 240 a year of property
 * insurance that stops with the loan, 180 a year of life insurance to its planned end, and fees of
 * 500 and 50, it costs 122,681.65 in all at an effective rate of 3.86 %, and the extra payment saves
 * 2,237.56 of interest and a 240 premium, less its 50 fee: 2,427.56.
 *
 * Both storage modes, at a phone's width and a desktop's; the layout at 360x800, 390x655 and
 * 1280x800.
 */
import { expect, test } from '@playwright/test'
import { small } from './fingertips'
import { sheetAtRest } from './line-form'
import { addFee, addPolicy, openCostForm, sendCostForm } from './loan-costs-forms'
import { retype } from './loan-form'
import { gotoServerless, login, navigateToRoute } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

interface Mode {
  name: 'cloud' | 'local-first'
  goto: (page: Page) => Promise<void>
}

async function leaveOnboarding(page: Page): Promise<void> {
  await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
    await page.getByTestId('onboarding-skip').click()
    const confirm = page.getByTestId('confirm-accept')
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click()
  })
}

const MODES: Mode[] = [
  {
    name: 'cloud',
    goto: async (page) => {
      await leaveOnboarding(page)
      await login(page)
      await navigateToRoute(page, 'loans')
      await expect(page.getByTestId('loans-header')).toBeVisible({ timeout: 20_000 })
    },
  },
  {
    name: 'local-first',
    goto: async (page) => {
      await leaveOnboarding(page)
      await gotoServerless(page, 'loans', 'loans-header')
    },
  },
]

const WIDTHS = [
  { name: 'a phone', viewport: { width: 360, height: 800 }, touch: true },
  { name: 'a desktop', viewport: { width: 1280, height: 800 }, touch: false },
] as const

type Method = 'GET' | 'POST' | 'DELETE'

async function viaApp<T = unknown>(
  page: Page,
  method: Method,
  url: string,
  body?: unknown
): Promise<T> {
  const answer = await page.evaluate(
    async (req) => {
      const spec = '/src/core/api.ts'
      const mod = (await import(/* @vite-ignore */ spec)) as {
        apiGet: (url: string) => Promise<unknown>
        apiPost: (url: string, body: unknown) => Promise<unknown>
        apiDelete: (url: string) => Promise<unknown>
      }
      if (req.method === 'GET') return mod.apiGet(req.url)
      if (req.method === 'POST') return mod.apiPost(req.url, req.body)
      return mod.apiDelete(req.url)
    },
    { method, url, body }
  )
  return answer as T
}

/** The invented loan and its extra payment, as the Loans dialog and Extra payments save them. */
async function addLoan(page: Page, name: string): Promise<number> {
  const made = await viaApp<{ id: number }>(page, 'POST', '/api/loans', {
    name,
    principal: 100000,
    interest_rate: 3,
    term_months: 120,
    start_date: '2040-02-15',
    rate_periods: [],
    repayment_type: 'annuity_residual',
    residual_amount: 30000,
    interest_method: 'proportional',
    bank_rounding: 1,
    payout_date: '2040-01-08',
    interest_only_months: null,
  })
  await viaApp(page, 'POST', `/api/loans/${made.id}/prepayments`, {
    amount: 5000,
    note: '',
    paid_on: '2040-03-27',
  })
  return made.id
}

async function sweep(page: Page, mode: Mode, stamp: string): Promise<void> {
  if (mode.name !== 'cloud' || !stamp) return
  const loans = await viaApp<{ id: number; name: string }[]>(page, 'GET', '/api/loans').catch(
    () => []
  )
  for (const loan of loans.filter((l) => l.name.includes(stamp))) {
    await viaApp(page, 'DELETE', `/api/loans/${loan.id}`)
  }
}

async function openTab(page: Page, id: number, tab: 'costs' | 'extras'): Promise<void> {
  await page.evaluate((hash) => {
    window.location.hash = hash
  }, `#loans/${id}/${tab}`)
  await expect(page.getByTestId(`loans-tab-${tab}`)).toHaveAttribute('aria-selected', 'true', {
    timeout: 20_000,
  })
  await expect(page.getByTestId(`loans-${tab}`)).toBeVisible()
}

const openCosts = (page: Page, id: number): Promise<void> => openTab(page, id, 'costs')

/** A summary figure by its label. */
const figure = (page: Page, label: string): Locator =>
  page
    .getByTestId('loans-costs-summary')
    .locator('div')
    .filter({
      has: page.getByText(label, { exact: true }),
    })

async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflow, `${where}: px past the right edge`).toBeLessThanOrEqual(0)
}

/** Opens an "i" and checks it is a fingertip's target whose panel stays in the window. */
async function openTip(page: Page, tip: Locator, panelId: string): Promise<Locator> {
  await tip.scrollIntoViewIfNeeded()
  await tip.click()
  const panel = page.getByTestId(panelId)
  await expect(panel).toBeVisible()
  const box = (await tip.boundingBox())!
  expect(box.width, 'the "i" target width').toBeGreaterThanOrEqual(44)
  expect(box.height, 'the "i" target height').toBeGreaterThanOrEqual(44)
  const shown = (await panel.boundingBox())!
  const size = page.viewportSize()!
  expect(shown.x).toBeGreaterThanOrEqual(0)
  expect(shown.x + shown.width).toBeLessThanOrEqual(size.width)
  expect(shown.y + shown.height).toBeLessThanOrEqual(size.height)
  return panel
}

for (const mode of MODES) {
  for (const width of WIDTHS) {
    const smoke = mode.name === 'cloud' && width.touch ? ' @smoke' : ''
    test.describe(`Costs, ${mode.name}, on ${width.name}`, () => {
      test.use({ viewport: width.viewport, hasTouch: width.touch, isMobile: width.touch })
      let stamp = ''

      test.beforeEach(async ({ page }) => {
        test.setTimeout(150_000)
        stamp = `${Date.now().toString(36)}${test.info().parallelIndex}`
        await mode.goto(page)
      })

      test.afterEach(async ({ page }) => {
        await sweep(page, mode, stamp)
      })

      test(`counts insurance and fees, gives the effective rate, and says what each extra payment saves${smoke}`, async ({
        page,
      }) => {
        const id = await addLoan(page, `zz-costs-${stamp}`)
        await openCosts(page, id)
        await expect(figure(page, 'Insurance')).toContainText('0.00')

        // A refused fee is said under its questions, and nothing is added.
        const fee = await openCostForm(page, 'fee')
        await fee.getByTestId('loans-fee-save').click()
        const date = fee.getByTestId('loans-fee-date')
        await expect(date).toHaveAttribute('aria-invalid', 'true')
        await expect(date).toHaveAccessibleDescription(/Choose the day the fee was paid\./)
        await expect(fee.getByTestId('loans-fee-amount')).toHaveAccessibleDescription(
          /Enter the fee\./
        )
        await fee.getByTestId('loans-fee-cancel').click()
        await expect(fee).toHaveCount(0)
        await expect(page.getByTestId('loans-fee')).toHaveCount(0)

        await addPolicy(page, {
          name: 'Property',
          amount: '240',
          renews: '2040-01-08',
          stops: true,
        })
        await addPolicy(page, { name: 'Life', amount: '180', renews: '2040-03-01', stops: false })
        await expect(page.getByTestId('loans-policy').filter({ hasText: 'Life' })).toContainText(
          "Runs to the loan's planned end."
        )
        await addFee(page, { date: '2040-01-08', amount: '500', note: 'Paperwork' })
        await addFee(page, { date: '2040-03-27', amount: '50', note: 'Extra payment paperwork' })
        await expect(page.getByTestId('loans-fee')).toHaveCount(2)

        await expect(figure(page, 'Insurance')).toContainText('4,200.00')
        await expect(figure(page, 'Fees')).toContainText('550.00')
        await expect(page.getByTestId('loans-costs-total')).toContainText('122,681.65')
        await expect(page.getByTestId('loans-costs-rate')).toContainText('3.86%')

        const total = await openTip(
          page,
          page.getByTestId('loans-costs-total-tip'),
          'loans-costs-total-tip-panel'
        )
        await expect(total).toContainText(
          /Insurance: \D{0,4}4,200\.00, 20 premiums: Property 10 × \D{0,4}240\.00, Life 10 × \D{0,4}180\.00\./
        )
        await expect(total).toContainText(/the loan costs \D{0,4}22,681\.65\./)
        await page.keyboard.press('Escape')
        const rate = await openTip(
          page,
          page.getByTestId('loans-costs-rate-tip'),
          'loans-costs-rate-tip-panel'
        )
        await expect(rate).toContainText('Effective rate from the payout: 3.8587%')
        await page.keyboard.press('Escape')

        // From today: the loan pays out in 2040, so today's window is the payout's. Its "i" says
        // it is the rate a bank prints on each new plan.
        await expect(page.getByTestId('loans-costs-rate-today')).toContainText('3.86%')
        const today = await openTip(
          page,
          page.getByTestId('loans-costs-rate-today-tip'),
          'loans-costs-rate-today-tip-panel'
        )
        await expect(today).toContainText(
          "Banks print this rate on each new repayment plan, so it's the one to compare with your latest plan."
        )
        await page.keyboard.press('Escape')

        // Without extra payments: the same loan, its rate changes and charges kept.
        await expect(page.getByTestId('loans-costs-rate-without')).toContainText('3.80%')
        const without = await openTip(
          page,
          page.getByTestId('loans-costs-rate-without-tip'),
          'loans-costs-rate-without-tip-panel'
        )
        await expect(without).toContainText('Rate without extra payments: 3.7959%')
        await expect(without).toContainText(
          'Everything else stays in: its rate changes, interim interest, insurance and its other fees.'
        )
        await page.keyboard.press('Escape')

        const saving = page.getByTestId('loans-saving')
        await expect(saving).toHaveCount(1)
        for (const words of [
          '9 months sooner',
          /Interest saved\s*\D{0,4}2,237\.56/,
          /Insurance saved\s*\D{0,4}240\.00/,
          /Fees\s*\D{0,4}50\.00/,
          /Net saving\s*\D{0,4}2,427\.56/,
        ]) {
          await expect(saving).toContainText(words)
        }
        const why = await openTip(
          page,
          saving.getByTestId('loans-saving-tip'),
          'loans-saving-tip-panel'
        )
        await expect(why).toContainText(
          /Net: \D{0,4}2,237\.56 \+ \D{0,4}240\.00 − \D{0,4}50\.00 = \D{0,4}2,427\.56\./
        )
        await expect(why).toContainText(
          "Each extra payment is compared on its own, so these rows don't add up exactly to all of them together."
        )
        await expectNoSidewaysScroll(page, 'Costs with an "i" open')
        await page.keyboard.press('Escape')

        // Changed: the life insurance costs 200 a year now.
        await page
          .getByTestId('loans-policy')
          .filter({ hasText: 'Life' })
          .getByTestId('loans-policy-change')
          .click()
        await expect(page.getByTestId('loans-policy-name')).toHaveValue('Life')
        await retype(page.getByTestId('loans-policy-amount'), '200')
        await sendCostForm(page, 'policy')
        await expect(page.getByTestId('loans-policy').filter({ hasText: 'Life' })).toContainText(
          '200.00 a year'
        )
        await expect(figure(page, 'Insurance')).toContainText('4,400.00')

        // Removed: the paperwork fee goes, and the total with it.
        await page
          .getByTestId('loans-fee')
          .filter({ hasText: 'Paperwork' })
          .filter({ hasNotText: 'Extra' })
          .getByTestId('loans-fee-remove')
          .locator('button')
          .click()
        await page.getByRole('button', { name: 'Remove', exact: true }).click()
        await expect(page.getByTestId('loans-fee')).toHaveCount(1)
        await expect(figure(page, 'Fees')).toContainText('50.00')
      })
    })
  }
}

test.describe('Costs fits the screen', () => {
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 655 },
    { width: 1280, height: 800 },
  ]) {
    const phone = viewport.width < 768
    test.describe(`${viewport.width}x${viewport.height}`, () => {
      test.use({ viewport, hasTouch: phone, isMobile: phone })

      test('with no sideways scroll, fingertip targets on a phone, and nothing clipped', async ({
        page,
      }) => {
        test.setTimeout(120_000)
        await leaveOnboarding(page)
        await gotoServerless(page, 'loans', 'loans-header')
        const id = await addLoan(page, 'Layout flat')
        await viaApp(page, 'POST', `/api/loans/${id}/insurances`, {
          name: 'Property insurance with a long name',
          yearly_amount: 240,
          renewal_date: '2040-01-08',
          until_loan_end: 1,
        })
        await viaApp(page, 'POST', `/api/loans/${id}/fees`, {
          date: '2040-03-27',
          amount: 50,
          note: 'Paperwork for the extra payment, filed at the branch',
        })
        await openCosts(page, id)
        await expect(page.getByTestId('loans-policy')).toHaveCount(1)
        await expectNoSidewaysScroll(page, 'Costs')
        // The tab itself is in view once it is the one open.
        const tab = (await page.getByTestId('loans-tab-costs').boundingBox())!
        expect(tab.x + tab.width, 'the Costs tab, scrolled into view').toBeLessThanOrEqual(
          viewport.width
        )

        const measured = await page.getByTestId('loans-costs').evaluate((root) => {
          const controls = [
            ...root.querySelectorAll<HTMLElement>('button, select, input:not([type="checkbox"])'),
          ].map((el) => {
            const box = el.getBoundingClientRect()
            return {
              what: el.getAttribute('aria-label') || el.textContent?.trim() || el.id,
              h: box.height,
              w: box.width,
            }
          })
          const clipped = [
            ...root.querySelectorAll<HTMLElement>('label, span, p, dt, dd, small, button'),
          ]
            .filter(
              (el) =>
                el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible'
            )
            .map((el) => el.textContent?.trim())
          return {
            controls,
            clipped,
            right: Math.max(
              ...[...root.querySelectorAll<HTMLElement>('*')].map(
                (el) => el.getBoundingClientRect().right
              )
            ),
          }
        })
        expect(measured.clipped, 'clipped text').toEqual([])
        expect(measured.right, 'past the window').toBeLessThanOrEqual(viewport.width)
        if (phone) {
          for (const control of measured.controls) {
            expect(control.h, `${control.what} height`).toBeGreaterThanOrEqual(44)
            expect(control.w, `${control.what} width`).toBeGreaterThanOrEqual(44)
          }
        }

        // Each form: nothing past the window's side, and a finger reaches all it asks.
        for (const of of ['policy', 'fee', 'extra'] as const) {
          if (of === 'extra') await openTab(page, id, 'extras')
          const form = await openCostForm(page, of)
          await sheetAtRest(form)
          await expectNoSidewaysScroll(page, `the ${of} form`)
          const box = (await form.boundingBox())!
          expect(box.y, `the ${of} form's top`).toBeGreaterThanOrEqual(0)
          expect(box.y + box.height, `the ${of} form's foot`).toBeLessThanOrEqual(viewport.height)
          if (phone) {
            const within = `[data-test-id="loans-${of}-form"]`
            expect(await small(page, { within }), `the ${of} form`).toEqual([])
          }
          await form.getByTestId(`loans-${of}-cancel`).click()
          await expect(form).toHaveCount(0)
        }
      })
    })
  }
})
