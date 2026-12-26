/** A loan's form on the line (src/features/loans/LoanForm.tsx), answered as a person answers it. */
import { expect } from '@playwright/test'
import { expectValue, setDay } from './line-form'
import type { Locator } from '@playwright/test'

export interface LoanAnswers {
  name?: string
  /** What was borrowed, as typed. */
  principal?: string
  rate?: string
  /** In months. */
  term?: string
  /** The first payment due, YYYY-MM-DD. */
  start?: string
}

/** Types over what a question holds, and waits until the form has it. */
export async function retype(field: Locator, text: string): Promise<void> {
  // Focus first: at rest an amount shows its cents, and on focus what was typed is put back.
  await field.focus()
  await field.fill(text)
  await expectValue(field, text)
}

/** Answers the questions given, and leaves the others as they are. */
export async function fillLoan(form: Locator, answers: LoanAnswers): Promise<void> {
  const { name, principal, rate, term, start } = answers
  if (name !== undefined) await form.getByTestId('loans-form-name').fill(name)
  if (principal !== undefined) await retype(form.getByTestId('loans-form-principal'), principal)
  if (rate !== undefined) await retype(form.getByTestId('loans-form-rate'), rate)
  if (term !== undefined) await retype(form.getByTestId('loans-form-term'), term)
  if (start !== undefined) await setDay(form.getByTestId('loans-form-start-date'), start)
}

/** The rates the loan changes to, a line each. */
export const rateLines = (form: Locator): Locator =>
  form.locator('[data-line^="rate_periods."][data-line$=".rate"]')

export interface RateAnswers {
  rate?: string
  /** The first and the last payment at this rate. */
  from?: string
  to?: string
}

/** Goes to a rate of the loan, whose payments are asked under it while it is open, and answers it. */
export async function fillRate(form: Locator, at: number, answers: RateAnswers): Promise<Locator> {
  const line = rateLines(form).nth(at)
  await line.getByTestId('loans-form-period-rate').click()
  await expect(line.getByTestId('loans-form-period-from')).toBeVisible()
  if (answers.rate !== undefined)
    await retype(line.getByTestId('loans-form-period-rate'), answers.rate)
  if (answers.from !== undefined)
    await retype(line.getByTestId('loans-form-period-from'), answers.from)
  if (answers.to !== undefined) await retype(line.getByTestId('loans-form-period-to'), answers.to)
  return line
}

/** Adds a rate the loan changes to, after the ones there are, and answers it. */
export async function addRate(form: Locator, answers: RateAnswers): Promise<Locator> {
  const had = await rateLines(form).count()
  await form.getByTestId('line-add-rates').click()
  await expect(rateLines(form)).toHaveCount(had + 1)
  return fillRate(form, had, answers)
}
