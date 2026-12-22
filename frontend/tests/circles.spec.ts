/**
 * The seven circles on Progress, in both storage modes: Your next step beside the drawing, each
 * circle with the person's own figure, a circle's own sheet at `#progress/<n>`, and a card
 * below zero counted as debt with no question asked about it, there or in Settings.
 *
 * The statement is generated here, relative to today: the last twelve full months, each with a
 * salary of 3,000, a rent of 1,000 and two grocery runs of 200. So a year is on file, all of it
 * sorted, own income covers the 1,400 spent a month, and with 2,800 in a savings account the money
 * in reach covers two months of essentials: the fourth circle, Solid ground, is the one being
 * worked on. Round invented values; nothing here is anyone's.
 */
import { expect, test } from '@playwright/test'
import { viaApp } from './form-errors-helpers'
import { bootSignedIn, deleteAccount, signUpAndIn } from './own-account'
import { E2E_BASE, gotoServerlessZeroState } from './test-helpers'
import type { Page } from '@playwright/test'

/** 'YYYY-MM' `n` months before this one. */
function monthsAgo(n: number): string {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const YEAR = [
  'Date,Description,Amount,Category,Type',
  ...[12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1].flatMap((n) => {
    const m = monthsAgo(n)
    return [
      `${m}-01,Salary,3000.00,Salary,income`,
      `${m}-02,Flat rent,-1000.00,Rent,expense`,
      `${m}-10,Corner market,-200.00,Groceries,expense`,
      `${m}-21,Corner market,-200.00,Groceries,expense`,
    ]
  }),
].join('\n')

/** What the drawing says at each circle, for the year above and 2,800 in reach, at 1280. */
const ROWS = [
  { state: 'reached', says: 'Clear picture12 months, Reached' },
  { state: 'reached', says: 'Paying your way€1,600 left a month, Reached' },
  { state: 'reached', says: 'Breathing room€2,800 in reach, Reached' },
  { state: 'current', says: "Solid ground2of 3 months, You're here" },
  { state: 'later', says: 'Room to choose, Later' },
  { state: 'later', says: 'Work optional, Later' },
  { state: 'later', says: 'More than enough, Later' },
]

/** Import a generated statement on the Import page, as pasted CSV. */
async function importStatement(page: Page, statement: string, rows: number): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = 'import'
  })
  await expect(page.getByTestId('import-header')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('import-tab-paste-csv').click()
  await page.getByTestId('import-paste-textarea').fill(statement)
  await page.getByTestId('import-paste-parse').click()
  await page.getByTestId('import-continue-mapping').click()
  await page.getByTestId('import-continue-preview').click()
  await expect(page.getByTestId('import-preview-total')).toHaveText(String(rows))
  await page.getByTestId('import-execute').click()
  await expect(page.getByTestId('import-result')).toContainText(`Imported ${rows}`, {
    timeout: 30_000,
  })
}

async function openProgress(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = 'progress'
  })
  await expect(page.getByTestId('progress-header')).toBeVisible({ timeout: 30_000 })
}

/** Each circle's state and words, read off the drawing, from the innermost out. */
async function rowsShown(page: Page) {
  const out: Array<{ state: string | null; says: string | null }> = []
  for (const circle of [1, 2, 3, 4, 5, 6, 7]) {
    const row = page.locator(`[data-circle-row="${circle}"]`)
    if ((await row.count()) === 0) return []
    out.push({ state: await row.getAttribute('data-state'), says: await row.textContent() })
  }
  return out
}

/** Local-first, through setup's first two steps, which make the space, and skip the rest. */
async function aSpaceOnly(page: Page): Promise<void> {
  await gotoServerlessZeroState(page, 'dashboard', 'onboarding-wizard')
  await expect(page.getByTestId('onboarding-step-space')).toBeVisible()
  await page.getByTestId('onboarding-next').click()
  await expect(page.getByTestId('onboarding-step-about')).toBeVisible()
  await page.getByTestId('onboarding-next').click()
  await expect(page.getByTestId('onboarding-step-account')).toBeVisible()
  await page.getByTestId('onboarding-skip').click()
  await page.getByTestId('confirm-accept').click()
  await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)
}

/** The year imported, 2,800 put in a savings account, and Progress open on the circles. */
async function aYearInSolidGround(page: Page): Promise<void> {
  await importStatement(page, YEAR, 48)
  await viaApp(page, 'POST', '/api/accounts', {
    name: 'Rainy day',
    type: 'savings',
    starting_balance: 2800,
  })
  await openProgress(page)
  await expect.poll(() => rowsShown(page), { timeout: 30_000 }).toEqual(ROWS)

  await expect(page.locator('[data-tour="progress-circles"]')).toHaveAttribute(
    'aria-label',
    "Your seven circles. You're in the fourth circle: Solid ground."
  )
  await expect(page.getByTestId('circles-reached').locator('summary')).toHaveText('3 of 7 reached')

  const step = page.locator('[data-tour="progress-next-step"]').getByTestId('next-step-card')
  await expect(step.getByTestId('next-step-title')).toHaveText('Grow your cushion to three months')
  await expect(step.getByTestId('next-step-why')).toHaveText(
    '€1,400 to go: €2,800 you can reach, against €1,400 needed a month.'
  )
  await expect(step.getByTestId('next-step-action')).toHaveAttribute('href', '#goals')
  // What comes after it is behind the (i), so the step says one thing.
  await step.getByTestId('next-step-more').click()
  await expect(page.getByRole('tooltip')).toHaveText(
    /After this: grow your cushion to six months and keep €30 more a month\.$/
  )
  await page.keyboard.press('Escape')
}

/** Open the fourth circle from the drawing, look at the next one, and go back with Escape. */
async function openAndCloseSolidGround(page: Page): Promise<void> {
  const row = page.locator('[data-circle-row="4"]')
  await row.click()
  await expect(page).toHaveURL(/#progress\/4/)
  const sheet = page.getByRole('dialog', { name: 'Solid ground' })
  await expect(sheet).toBeFocused()
  await expect(sheet.getByTestId('circle-view-title')).toHaveText('Solid ground')
  await expect(sheet.getByTestId('circle-view-state')).toHaveText("You're here")
  await expect(sheet.getByTestId('circle-view-to-go')).toHaveText('€1,400 to go.')
  // The page stays under it, out of reach.
  await expect(page.getByTestId('progress-list')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.getByTestId('progress-sheet')).toHaveCount(0)
  await expect(page).toHaveURL(/#progress(\?|$)/)
  await expect(row).toBeFocused()

  // The chain pages through the seven in one sheet, and Back leaves it in one go.
  await row.click()
  await page.locator('[data-page="5"]').click()
  await expect(page).toHaveURL(/#progress\/5/)
  await expect(page.getByTestId('circle-view-title')).toHaveText('Room to choose')
  await page.goBack()
  await expect(page.getByTestId('progress-sheet')).toHaveCount(0)
  await expect(page).toHaveURL(/#progress(\?|$)/)
}

/**
 * A card 300 below zero with no entries of its own. Nothing shows it cleared each month, so it
 * counts as carried, and with no rate set, as debt at 10% or more. Nothing is asked about it: the
 * card question was dropped on 16 Nov 2026, from Your next step, the circle's view and Settings.
 */
async function aCardCountsAsDebt(page: Page): Promise<void> {
  await viaApp(page, 'POST', '/api/accounts', {
    name: 'Travel card',
    type: 'credit',
    starting_balance: -300,
  })
  await openProgress(page)
  const step = page.locator('[data-tour="progress-next-step"]').getByTestId('next-step-card')
  await expect(step).toHaveAttribute('data-step', 'no-expensive-debt', { timeout: 30_000 })
  await expect(step.getByTestId('next-step-title')).toHaveText('Travel card carries €300')
  await expect(step.getByTestId('next-step-choice')).toHaveCount(0)

  await page.locator('[data-circle-row="4"]').click()
  const view = page.getByTestId('circle-view')
  const debt = view.locator('[data-check="no-expensive-debt"]')
  await expect(debt).toHaveAttribute('data-state', 'not-yet', { timeout: 30_000 })
  await expect(debt.getByTestId('circle-check-waiting')).toHaveCount(0)
  await expect(view.getByTestId('circle-card-choice')).toHaveCount(0)
  await expect(view).not.toContainText('carry a balance')

  await page.evaluate(() => {
    window.location.hash = 'settings'
  })
  await expect(page.getByTestId('settings-header')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('settings-tab-general').click()
  const answers = page.getByTestId('settings-circle-answers')
  await expect(answers).toBeVisible({ timeout: 30_000 })
  await expect(answers.getByTestId('settings-answer-card')).toHaveCount(0)
  await expect(answers).not.toContainText('carry a balance')
}

test.describe('The seven circles @smoke', () => {
  test.beforeEach(() => {
    test.setTimeout(150_000)
  })

  test('local-first: the circles read a year, and one opens from the drawing', async ({ page }) => {
    await aSpaceOnly(page)

    // Nothing on file yet: Getting started's first step, and the first circle "for now".
    await openProgress(page)
    const step = page.locator('[data-tour="progress-next-step"]').getByTestId('next-step-card')
    await expect(step.getByTestId('next-step-title')).toHaveText('Import a year of statements', {
      timeout: 30_000,
    })
    const first = page.locator('[data-circle-row="1"]')
    await expect(first).toHaveText("Clear picture0of 12 months, You're here")
    await first.click()
    await expect(page.getByTestId('circles-waiting')).toHaveText(
      'Your figures appear once 3 finished months are tracked.'
    )
    await page.getByTestId('progress-sheet-close').click()
    await expect(page.getByTestId('progress-sheet')).toHaveCount(0)

    await aYearInSolidGround(page)
    await openAndCloseSolidGround(page)
    await aCardCountsAsDebt(page)
  })

  test("signed in: the circles read a year, and a circle's address survives a reload", async ({
    page,
  }) => {
    const ctx = page.context()
    const { email } = await signUpAndIn(ctx)
    try {
      await bootSignedIn(ctx)
      await page.goto(`${E2E_BASE}/#dashboard`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      await expect(page.getByTestId('onboarding-step-space')).toBeVisible({ timeout: 30_000 })
      await page.getByTestId('onboarding-skip').click()
      await page.getByTestId('confirm-accept').click()
      await expect(page.getByTestId('onboarding-wizard')).toHaveCount(0)

      await aYearInSolidGround(page)
      await openAndCloseSolidGround(page)

      await page.goto(`${E2E_BASE}/#progress/3`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
      await page.reload({ waitUntil: 'domcontentloaded' })
      const view = page.getByTestId('circle-view')
      await expect(view.getByTestId('circle-view-title')).toHaveText('Breathing room', {
        timeout: 30_000,
      })
      await expect(view.getByTestId('circle-view-state')).toHaveText('Reached')
      // Opened by its address, nothing on the page is behind it: Close stays on Progress.
      await page.getByTestId('progress-sheet-close').click()
      await expect(page).toHaveURL(/#progress(\?|$)/)
      await expect(page.locator('[data-circle-row="3"]')).toBeFocused()

      await aCardCountsAsDebt(page)
    } finally {
      await deleteAccount(ctx, email)
    }
  })
})

test.describe('The seven circles, compared', () => {
  test('local-first: the cards carry a band and say where their figures come from, and ask how you live and who the space covers', async ({
    page,
  }) => {
    test.setTimeout(150_000)
    await aSpaceOnly(page)
    await aYearInSolidGround(page)

    await page.locator('[data-circle-row="4"]').click()
    const compare = page.getByTestId('circle-view').getByTestId('circle-compare')
    await expect(compare.locator('summary').first()).toContainText('How you compare', {
      timeout: 30_000,
    })
    await compare.locator('summary').first().click()
    const cushion = compare.locator('[data-card="cushion"]')
    await expect(cushion.getByTestId('benchmark-title')).toHaveText(
      'Your cash covers 2 months of essentials'
    )
    await expect(cushion.locator('li[data-kind="band"]')).toHaveText('Typical')
    await expect(cushion.getByTestId('benchmark-bar')).toHaveAttribute(
      'aria-label',
      'Typical: 1 to 6 months. Yours: 2.'
    )
    const where = cushion.getByTestId('benchmark-where')
    await where.locator('summary').click()
    const links = where.locator('a')
    await expect(links.first()).toBeVisible()
    for (const href of await links.evaluateAll((all) =>
      all.map((link) => link.getAttribute('href'))
    )) {
      expect(href).toMatch(/^https:\/\//)
    }

    // Paying your way: rent is a third of take-home pay, and the housing card asks how you live.
    await page.evaluate(() => {
      window.location.hash = 'progress/2'
    })
    const paying = page.getByTestId('circle-view')
    await expect(paying.getByTestId('circle-view-title')).toHaveText('Paying your way')
    // Another circle's folds start closed.
    await paying.getByTestId('circle-compare').locator('summary').first().click()
    const housing = paying.locator('[data-card="housing"]')
    await expect(housing.getByTestId('benchmark-title')).toHaveText(
      'Housing takes 33.3% of your take-home pay',
      { timeout: 30_000 }
    )
    await expect(paying.locator('[data-card="groceries"] li[data-kind="band"]')).toHaveText(
      'Above typical'
    )
    const question = housing.getByTestId('circle-question-tenure')
    await expect(question.locator('legend')).toHaveText('How do you live?')
    await question
      .getByTestId('circle-tenure-choice')
      .filter({ hasText: /^Rent$/ })
      .click()
    await expect(question).toHaveCount(0)
    await expect(housing.getByTestId('benchmark-body')).toHaveText(
      'Households in the EU spend 18.9% on average (2025).'
    )

    // The subscriptions on Bills lead, and the card asks who the space covers until it knows.
    await expect(paying.getByTestId('benchmark-card').first()).toHaveAttribute(
      'data-card',
      'subscriptions'
    )
    const subscriptions = paying.locator('[data-card="subscriptions"]')
    await expect(subscriptions.getByTestId('benchmark-title')).toHaveText(
      'No subscriptions on Bills'
    )
    const household = subscriptions.getByTestId('circle-space-household')
    await household.getByTestId('circle-space-adults-2').click()
    await expect(household).toHaveCount(0)

    // Kept in About this space, where it can change.
    await page.evaluate(() => {
      window.location.hash = 'settings'
    })
    await page.getByTestId('settings-tab-general').click()
    const tenure = page.getByTestId('settings-answer-tenure')
    await expect(tenure.locator('input:checked')).toHaveCount(1, { timeout: 30_000 })
    await expect(tenure.locator('label:has(input:checked)')).toHaveText('Rent')
  })
})
