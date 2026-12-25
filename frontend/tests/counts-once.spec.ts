/**
 * Money put into a goal counts once when the answer to the first press is lost on the way back and
 * the person presses again (shared/once.ts). It used to be added twice.
 */
import { expect, test } from '@playwright/test'
import { bootSignedIn, deleteAccount, signUpAndIn } from './own-account'
import { E2E_BASE } from './test-helpers'
import { leaveOnboarding } from './form-errors-helpers'

test('a contribution pressed again after a lost answer is in the goal once @smoke', async ({
  browser,
}) => {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  const { email } = await signUpAndIn(ctx)
  try {
    await bootSignedIn(ctx)
    const made = await ctx.request.post(`${E2E_BASE}/api/savings-goals`, {
      data: { name: 'Sample boat', target_amount: 1000 },
    })
    expect(made.ok(), await made.text()).toBeTruthy()
    const goal = ((await made.json()) as { id: number }).id
    const page = await ctx.newPage()
    await page.goto('/#goals')
    await leaveOnboarding(page)
    await page.goto('/#goals')
    await page.getByTestId('goals-header').waitFor()

    // The Worker takes the first press and saves it; the answer never reaches the page.
    let presses = 0
    await page.route(`**/api/savings-goals/${goal}/contribute`, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      presses += 1
      if (presses > 1) return route.continue()
      await route.fetch()
      await route.abort('connectionreset')
    })
    await page.getByTestId('goal-contribute-btn').first().click()
    await page.getByTestId('goal-contribute-amount').fill('50')
    const form = page.getByTestId('goal-contribute-form')
    await form.getByTestId('goal-contribute-submit').click()
    await expect(form).toContainText('it counts only once')

    await form.getByTestId('goal-contribute-submit').click()
    await expect(form).toHaveCount(0)
    expect(presses).toBe(2)
    const goals = await ctx.request.get(`${E2E_BASE}/api/savings-goals`)
    const rows = (await goals.json()) as { id: number; current_amount: number }[]
    expect(rows.find((row) => row.id === goal)?.current_amount).toBe(50)
  } finally {
    await deleteAccount(ctx, email)
    await ctx.close()
  }
})
