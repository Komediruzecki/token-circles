/**
 * What a loan's Costs and Extra payments add and change, each in its own form on the line
 * (src/features/loans/LoanCostDialogs.tsx, ExtraPaymentDialog.tsx), answered as a person answers it.
 */
import { expect } from '@playwright/test'
import { ensureLine, setDay, turnSwitch } from './line-form'
import { retype } from './loan-form'
import type { Locator, Page } from '@playwright/test'

/** The three forms, by the name their controls start with. */
export type CostForm = 'policy' | 'fee' | 'extra'

export const costForm = (page: Page, of: CostForm): Locator => page.getByTestId(`loans-${of}-form`)

/** Opens the form for a new one with the tab's own button. */
export async function openCostForm(page: Page, of: CostForm): Promise<Locator> {
  await page.getByTestId(`loans-${of}-add`).click()
  const form = costForm(page, of)
  await expect(form).toBeVisible()
  return form
}

/** Sends the form and waits until it is gone, which is after the save is through. */
export async function sendCostForm(page: Page, of: CostForm): Promise<void> {
  await costForm(page, of).getByTestId(`loans-${of}-save`).click()
  await expect(costForm(page, of)).toHaveCount(0)
}

/** Writes a note, behind its chip until there is one. */
async function writeNote(form: Locator, of: CostForm, note: string): Promise<void> {
  await ensureLine(form, 'note', form.getByTestId(`loans-${of}-note`))
  await form.getByTestId(`loans-${of}-note`).fill(note)
}

export interface PolicyAnswers {
  name: string
  /** What it costs a year, as typed. */
  amount: string
  /** The day it renews, YYYY-MM-DD. */
  renews: string
  /** Whether it stops with the loan. */
  stops: boolean
}

export async function addPolicy(page: Page, policy: PolicyAnswers): Promise<void> {
  const form = await openCostForm(page, 'policy')
  await form.getByTestId('loans-policy-name').fill(policy.name)
  await retype(form.getByTestId('loans-policy-amount'), policy.amount)
  await setDay(form.getByTestId('loans-policy-renewal'), policy.renews)
  await turnSwitch(form.getByTestId('loans-policy-until'), policy.stops)
  await sendCostForm(page, 'policy')
}

export async function addFee(
  page: Page,
  fee: { date: string; amount: string; note: string }
): Promise<void> {
  const form = await openCostForm(page, 'fee')
  await retype(form.getByTestId('loans-fee-amount'), fee.amount)
  await setDay(form.getByTestId('loans-fee-date'), fee.date)
  await writeNote(form, 'fee', fee.note)
  await sendCostForm(page, 'fee')
}

/** Answers the extra payment that is open: how much, and the day it is paid. */
export async function answerExtra(
  form: Locator,
  extra: { amount?: string; day?: string }
): Promise<void> {
  if (extra.amount !== undefined) await retype(form.getByTestId('loans-extra-amount'), extra.amount)
  if (extra.day !== undefined) await setDay(form.getByTestId('loans-extra-paid-on'), extra.day)
}
