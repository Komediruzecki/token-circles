/**
 * "Match my bank to the cent": the Loans dialog asks for the loan's type first, then only what that
 * type needs, each with where the bank's plan shows it; the terms are saved; and Month by month
 * explains every recalculation with an "i" beside it. An extra payment can carry the day it was
 * paid, and its "i" says the day interest and the rule that chose the new installment and end date.
 *
 * Invented loan: 100,000 at 3 % over 120 months, 30,000 left for the last installment, paid out on
 * 8 January 2040, first payment 15 February 2040. 5,000 more on 27 March 2040 owes 5.00 for its 12
 * days, and rule 8 takes 109 payments at 746.48, where 108 would need 751.89 (an independent
 * Decimal reference, as in frontend/src/core/__tests__/loanScheduleBank.test.ts).
 *
 * Both storage modes, at a phone's width and a desktop's. The layout is checked at 360x800,
 * 390x655 and 1280x800: no sideways scroll, fingertip targets on a phone, nothing clipped.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless, login, navigateToRoute, openPageAdd } from './test-helpers'
import type { Locator, Page } from '@playwright/test'

interface Mode {
  name: 'cloud' | 'local-first'
  goto: (page: Page) => Promise<void>
}

/** The setup wizard can open over local-first's demo: leave it each time it shows up. */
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

const dialog = (page: Page): Locator => page.getByTestId('loans-modal')
const field = (page: Page, label: string): Locator =>
  dialog(page).getByLabel(label, { exact: true })
/** The "i" beside a field's label: its name is what it explains. */
const explained = (page: Page, field: string): Locator =>
  dialog(page).getByTestId(`loans-form-${field}-info`)
const submit = (page: Page) => dialog(page).locator('button[type="submit"]').click()
const toasts = (page: Page): Locator => page.getByRole('region', { name: 'Notifications' })

/** The labels of the details each type asks for, in the order they show. */
const RESIDUAL = 'Residual value'
const PAYOUT = 'Payout date (optional)'
const INTEREST_ONLY = 'Interest-only months (optional)'
const METHOD = 'Monthly rate'
const ROUNDING = 'Round to the cent each month, as the bank does'

type Method = 'GET' | 'POST' | 'DELETE'

/** A request through the app's own API client, in whichever storage mode the page runs. */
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

interface StoredLoan {
  id: number
  name: string
  repayment_type?: string | null
  residual_amount?: number | null
  bank_rounding?: number | null
  payout_date?: string | null
  prepayments?: { month: number; amount: number; paid_on?: string | null }[]
}

async function loanNamed(page: Page, name: string): Promise<StoredLoan | undefined> {
  const loans = await viaApp<StoredLoan[]>(page, 'GET', '/api/loans')
  const listed = loans.find((loan) => loan.name === name)
  return listed ? viaApp<StoredLoan>(page, 'GET', `/api/loans/${listed.id}`) : undefined
}

/** The Worker's database outlives a local run: take out the loans a case made. */
async function sweep(page: Page, mode: Mode, stamp: string): Promise<void> {
  if (mode.name !== 'cloud' || !stamp) return
  const loans = await viaApp<StoredLoan[]>(page, 'GET', '/api/loans').catch(() => [])
  for (const loan of loans.filter((l) => l.name.includes(stamp))) {
    await viaApp(page, 'DELETE', `/api/loans/${loan.id}`)
  }
}

/** Opens a tab of the loan's own page. */
async function openTab(page: Page, id: number, tab: 'schedule' | 'extras'): Promise<void> {
  await page.evaluate((hash) => {
    window.location.hash = hash
  }, `#loans/${id}/${tab}`)
  await expect(page.getByTestId(`loans-tab-${tab}`)).toHaveAttribute('aria-selected', 'true', {
    timeout: 20_000,
  })
}

/** Nothing on the page reaches past the right edge of the window. */
async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  )
  expect(overflow, `${where}: px past the right edge`).toBeLessThanOrEqual(0)
}

/** An "i" is a fingertip's target, and its explanation opens inside the window. */
async function expectTipFits(page: Page, tip: Locator, panel: Locator): Promise<void> {
  const box = (await tip.boundingBox())!
  expect(box.width, 'the "i" target width').toBeGreaterThanOrEqual(44)
  expect(box.height, 'the "i" target height').toBeGreaterThanOrEqual(44)
  const shown = (await panel.boundingBox())!
  const size = page.viewportSize()!
  expect(shown.x, 'the panel left edge').toBeGreaterThanOrEqual(0)
  expect(shown.x + shown.width, 'the panel right edge').toBeLessThanOrEqual(size.width)
  expect(shown.y + shown.height, 'the panel bottom edge').toBeLessThanOrEqual(size.height)
}

for (const mode of MODES) {
  for (const width of WIDTHS) {
    const smoke = mode.name === 'cloud' && width.touch ? ' @smoke' : ''
    test.describe(`Match my bank to the cent, ${mode.name}, on ${width.name}`, () => {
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

      test(`asks for the type, then what it needs, and the schedule explains each recalculation${smoke}`, async ({
        page,
      }) => {
        const name = `zz-bank-${stamp}`
        await openPageAdd(page, 'add-loan-btn')
        await expect(dialog(page)).toBeVisible()

        // The basic form is as it was: the section is shut and asks for nothing.
        const toggle = dialog(page).getByTestId('loans-form-bank-toggle')
        await expect(toggle).toHaveText('Match my bank to the cent')
        await expect(toggle).toHaveAttribute('aria-expanded', 'false')
        await expect(field(page, 'Loan type')).toHaveCount(0)

        // Opened, it asks for the type first, and nothing else until there is one.
        await toggle.click()
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        await expect(field(page, 'Loan type')).toHaveValue('')
        await expect(explained(page, 'type')).toHaveAccessibleName(
          /annuity, annuity with a residual value, or equal principal/
        )
        for (const label of [RESIDUAL, PAYOUT, INTEREST_ONLY, METHOD, ROUNDING]) {
          await expect(field(page, label), label).toHaveCount(0)
        }
        await expect(dialog(page).getByRole('button', { name: 'Tell us about it' })).toBeVisible()

        // Each type asks for what it needs, each detail saying where the plan shows it.
        await field(page, 'Loan type').selectOption('annuity_residual')
        await expect(explained(page, 'residual')).toHaveAccessibleName(/residual value/)
        await expect(explained(page, 'payout')).toHaveAccessibleName(/paid the loan out/)
        await expect(explained(page, 'interest-only')).toHaveAccessibleName(/only interest/)
        await expect(explained(page, 'method')).toHaveAccessibleName(/proportional or conformal/)
        await expect(field(page, ROUNDING)).toBeChecked()
        await expect(dialog(page).getByTestId('loans-form-bank-how')).toContainText(
          "Equal principal and the conformal rate follow the textbook rule and haven't been checked against a bank's plan yet"
        )
        await field(page, 'Loan type').selectOption('annuity')
        await expect(field(page, RESIDUAL)).toHaveCount(0)
        await expect(field(page, PAYOUT)).toBeVisible()
        await field(page, 'Loan type').selectOption('equal_principal')
        await expect(field(page, RESIDUAL)).toHaveCount(0)
        await field(page, 'Loan type').selectOption('annuity_residual')

        await field(page, 'Name').fill(name)
        await field(page, 'Amount borrowed').fill('100000')
        await field(page, 'Interest rate (%)').fill('3')
        await field(page, 'Term (months)').fill('120')
        await field(page, 'First payment due').fill('2040-02-15')
        await field(page, PAYOUT).fill('2040-01-08')

        // A residual as large as the loan is refused under its field.
        await field(page, RESIDUAL).fill('100000')
        await submit(page)
        await expect(field(page, RESIDUAL)).toHaveAttribute('aria-invalid', 'true')
        await expect(field(page, RESIDUAL)).toHaveAccessibleDescription(
          /Keep the residual value below the amount borrowed\./
        )
        await field(page, RESIDUAL).fill('30000')
        // A rate change, for an "i" of its own.
        await dialog(page).getByRole('button', { name: 'Add a rate period' }).click()
        const period = dialog(page).getByTestId('loans-form-rate-period').first()
        await period.getByLabel('Rate (%)', { exact: true }).fill('4.2')
        await period.getByLabel('From payment', { exact: true }).fill('25')
        // The day on the plan is the day on the screen: payment 25's interest runs from 15 Jan.
        await expect(
          period.getByLabel('From payment', { exact: true })
        ).toHaveAccessibleDescription('Due 15 Feb 2042, on interest from 15 Jan 2042.')
        await expect(explained(page, 'periods')).toHaveAccessibleName(
          /A rate from 1 Mar is charged on the interest from that day, so the first installment at the new rate is the one due 1 Apr\.$/
        )
        await submit(page)
        await expect(dialog(page)).toHaveCount(0)
        await expect(toasts(page).getByText(`Added "${name}" to your loans.`)).toBeVisible()

        const saved = (await loanNamed(page, name))!
        expect(saved).toMatchObject({
          repayment_type: 'annuity_residual',
          residual_amount: 30000,
          bank_rounding: 1,
          payout_date: '2040-01-08',
        })

        // The day an extra payment was paid: the list of payments gives way to what the day says.
        await openTab(page, saved.id, 'extras')
        // How a saved extra payment finishes the loan sooner is in the "i" beside the title.
        await page.getByTestId('loans-extras-tip').click()
        await expect(page.getByTestId('loans-extras-tip-panel')).toContainText(
          'shortest term whose installment is no higher than before'
        )
        await page.keyboard.press('Escape')
        const add = page.getByTestId('loans-extra-form')
        await add.getByTestId('loans-extra-amount').fill('5000')
        await add.getByTestId('loans-extra-paid-on').fill('2040-03-27')
        await expect(add.getByTestId('loans-extra-month')).toHaveCount(0)
        await expect(add.getByTestId('loans-extra-paid-on-hint')).toHaveText(
          'After payment 2 (15 Mar 2040): 12 days of interest on it go with the next installment.'
        )
        await expectNoSidewaysScroll(page, 'the extra payment form with a day')
        await add.getByTestId('loans-extra-add').click()
        await expect(page.getByTestId('loans-extra-item').first()).toContainText(
          'Paid 27 Mar 2040, after payment 2'
        )
        expect((await loanNamed(page, name))?.prepayments).toEqual([
          expect.objectContaining({ month: 2, amount: 5000, paid_on: '2040-03-27' }),
        ])

        // Month by month: the interim interest is a row before the first payment.
        await openTab(page, saved.id, 'schedule')
        await expect(page.getByTestId('loans-schedule-bank')).toContainText(
          'Rounded as the bank does'
        )
        await page.getByTestId('loans-schedule-bank-tip').click()
        await expect(page.getByTestId('loans-schedule-bank-tip-panel')).toContainText(
          'the rate cut to 8 decimals, every amount to the cent'
        )
        await page.keyboard.press('Escape')
        const interim = page.getByTestId('loans-schedule-interim')
        await expect(interim).toContainText('58.33')
        await interim.getByTestId('loans-schedule-interim-tip').click()
        const interimPanel = page.getByTestId('loans-schedule-interim-tip-panel')
        await expect(interimPanel).toContainText('Interim interest')
        await expect(interimPanel).toContainText(
          'For the 7 days from the payout on 8 Jan 2040 to 15 Jan 2040'
        )
        await page.keyboard.press('Escape')

        // The extra payment's "i": the balance, the day interest, rule 8's choice, before and after.
        const second = page.getByTestId('loans-schedule-row').nth(1)
        const extraTip = second.getByTestId('loans-schedule-extra-tip')
        await extraTip.scrollIntoViewIfNeeded()
        await extraTip.click()
        const panel = page.getByTestId('loans-schedule-extra-tip-panel')
        await expect(panel).toBeVisible()
        for (const words of [
          /Extra payment of \D{0,4}5,000\.00 on 27 Mar 2040/,
          /Owed: \D{0,4}98,996\.89 before, \D{0,4}93,996\.89 after\./,
          /Day interest: \D{0,4}5\.00, for the 12 days since payment 2 \(15 Mar 2040\) at 3%, paid with the next installment\./,
          /Finish sooner, as banks do it: the shortest term whose installment is no higher than \D{0,4}750\.93 is 109 payments, at \D{0,4}746\.48\. 108 payments would need \D{0,4}751\.89, more than before\./,
          /Installment: \D{0,4}750\.93 before, \D{0,4}746\.48 after\./,
          /Last payment: 15 Jan 2050 before, 15 Apr 2049 after\./,
        ]) {
          await expect(panel).toContainText(words)
        }
        await expectTipFits(page, extraTip, panel)
        await expect(page.getByTestId('loans-schedule-row').nth(2)).toContainText('751.48')
        await page.keyboard.press('Escape')

        // The rate change's "i" says the installment was worked out again for the same end date.
        const rateRow = page.getByTestId('loans-schedule-row').nth(24)
        const rateTip = rateRow.getByTestId('loans-schedule-rate-tip')
        await rateTip.scrollIntoViewIfNeeded()
        await rateTip.click()
        const ratePanel = page.getByTestId('loans-schedule-rate-tip-panel')
        await expect(ratePanel).toContainText('Rate change on 15 Feb 2042: 3% to 4.2%')
        await expect(ratePanel).toContainText(
          'The installment is worked out again at the new rate for the 87 payments left, so the last payment stays on 15 Apr 2049.'
        )
        await expectTipFits(page, rateTip, ratePanel)
        await expectNoSidewaysScroll(page, 'Month by month with an "i" open')
        await page.keyboard.press('Escape')

        // Set back to none, the loan keeps none of the bank's terms.
        await navigateToRoute(page, 'loans')
        await page
          .getByTestId('loans-item')
          .filter({ has: page.getByText(name, { exact: true }) })
          .getByTestId('loans-item-menu')
          .click()
        await page.getByTestId('loans-item-edit').click()
        await expect(dialog(page).getByTestId('loans-form-bank-toggle')).toHaveAttribute(
          'aria-expanded',
          'true'
        )
        await expect(field(page, 'Loan type')).toHaveValue('annuity_residual')
        await expect(field(page, RESIDUAL)).toHaveValue('30000')
        await field(page, 'Loan type').selectOption('')
        await submit(page)
        await expect(dialog(page)).toHaveCount(0)
        expect(await loanNamed(page, name)).toMatchObject({
          repayment_type: null,
          residual_amount: null,
          bank_rounding: null,
          payout_date: null,
        })
      })
    })
  }
}

test.describe('Match my bank to the cent fits the screen', () => {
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
        await openPageAdd(page, 'add-loan-btn')
        await dialog(page).getByTestId('loans-form-bank-toggle').click()
        await field(page, 'Loan type').selectOption('annuity_residual')
        const section = dialog(page).getByTestId('loans-form-bank')
        await expect(field(page, RESIDUAL)).toBeVisible()
        await expectNoSidewaysScroll(page, 'the dialog with the section open')

        const measured = await section.evaluate((root) => {
          const sheet = root.closest('[data-test-id="loans-modal"]')!.firstElementChild!
          const overflowing = sheet.scrollWidth - sheet.clientWidth
          const controls = [
            ...root.querySelectorAll<HTMLElement>('button, select, input:not([type="checkbox"])'),
          ].map((el) => {
            const box = el.getBoundingClientRect()
            return {
              what: el.textContent?.trim() || el.getAttribute('aria-label') || el.id,
              h: box.height,
              w: box.width,
            }
          })
          // The checkbox is pressed through its label, on the same row.
          const check = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!
          const label = check.labels![0].getBoundingClientRect()
          const clipped = [...root.querySelectorAll<HTMLElement>('label, span, p, button')]
            .filter(
              (el) =>
                el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible'
            )
            .map((el) => el.textContent?.trim())
          // A select shows its chosen option on one line: every option has to fit the box.
          const pen = document.createElement('canvas').getContext('2d')!
          for (const select of root.querySelectorAll('select')) {
            const style = getComputedStyle(select)
            pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
            const room =
              select.clientWidth -
              parseFloat(style.paddingLeft) -
              parseFloat(style.paddingRight) -
              20
            for (const option of select.options) {
              if (pen.measureText(option.text).width > room) clipped.push(option.text)
            }
          }
          const edges = [...root.querySelectorAll<HTMLElement>('select, input, label, p')].map(
            (el) => el.getBoundingClientRect().right
          )
          return {
            overflowing,
            controls,
            checkRow: label.height,
            clipped,
            rightmost: Math.max(...edges),
            sheetRight: sheet.getBoundingClientRect().right,
          }
        })
        expect(measured.overflowing, 'the sheet scrolls sideways by').toBeLessThanOrEqual(0)
        expect(measured.clipped, 'clipped text').toEqual([])
        expect(measured.rightmost, 'a field past the sheet').toBeLessThanOrEqual(
          measured.sheetRight
        )
        if (phone) {
          for (const control of measured.controls) {
            expect(control.h, `${control.what} height`).toBeGreaterThanOrEqual(44)
          }
          expect(measured.checkRow, 'the rounding row').toBeGreaterThanOrEqual(44)
        }
      })
    })
  }
})
