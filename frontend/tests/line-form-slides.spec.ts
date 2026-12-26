/**
 * As a list shuts far down in a long form, the sheet is too short for where it stood. It goes to its end, and
 * all that stands in it slides there together (components/lineForm/lines.ts). The switch over the questions
 * stood at its new place at once, and the questions slid through its words.
 */
import { expect, test } from '@playwright/test'
import { choose, chooseFirst, setAmount, sheetAtRest } from './line-form'
import { gotoServerless, openPageAdd } from './test-helpers'

/** In each frame: how far down the sheet stands, and what is between its switch and its first question. */
type Frame = { down: number; between: number }

for (const { name, use } of [
  { name: 'a PC', use: { viewport: { width: 1280, height: 860 } } },
  {
    name: 'a small phone',
    use: { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true },
  },
]) {
  test.describe(name, () => {
    test.use(use)

    test('the switch over the questions goes along as a list shuts', async ({ page }) => {
      await gotoServerless(page, 'bills', 'bills-header')
      await openPageAdd(page, 'add-bill-btn')
      const form = page.getByTestId('bill-modal')
      await form.getByTestId('bill-form-name').fill('Example rent')
      await setAmount(form.getByTestId('bill-form-amount'), 100)
      await chooseFirst(form, 'bill-form-category')
      await choose(form, 'bill-form-frequency', { value: 'monthly' })
      const day = form.getByTestId('bill-form-date-calendar').getByRole('gridcell').nth(20)
      if (!(await day.isVisible())) await form.getByTestId('bill-form-date').click()
      await expect(day).toBeVisible()
      await sheetAtRest(form)

      const frames = await form.evaluateHandle((sheet) => {
        const kinds = sheet.querySelector('[role="radiogroup"]')!
        const first = sheet.querySelector('[data-line="name"]')!
        let body = kinds.parentElement!
        while (window.getComputedStyle(body).overflowY !== 'auto') body = body.parentElement!
        const seen: Frame[] = []
        const look = () => {
          seen.push({
            down: body.scrollTop,
            between: first.getBoundingClientRect().top - kinds.getBoundingClientRect().bottom,
          })
          requestAnimationFrame(look)
        }
        look()
        return seen
      })
      await day.click()
      await expect(form.getByTestId('bill-form-date-calendar')).toHaveCount(0)
      await sheetAtRest(form)
      const seen = await frames.jsonValue()
      expect(seen[0]!.down, 'it stood far down').toBeGreaterThan(seen.at(-1)!.down + 20)
      const between = seen.map((frame) => Math.round(frame.between))
      expect([...new Set(between)], 'one distance, all the way').toEqual([between[0]])
    })
  })
}
