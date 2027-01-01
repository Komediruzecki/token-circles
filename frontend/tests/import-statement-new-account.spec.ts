/**
 * A new account made on a statement's row in Import: each of its boxes has room for its words, on
 * a phone where a field's text is 16 px. "Opening balance (optional)" was cut at its end on every
 * phone width, in a card as narrow as the account menu. Local-first, an invented statement.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless } from './test-helpers'

const STATEMENT = [
  '"Booking Date","Value Date","Partner Name","Partner Iban",Type,"Payment Reference","Account Name","Amount (EUR)","Original Amount","Original Currency","Exchange Rate"',
  '2026-12-03,2026-12-03,"Example Shop",,Presentment,,"Main Account",-10,,,',
  '2026-12-05,2026-12-05,"Example Shop",,Presentment,,"Main Account",-20,,,',
].join('\n')

for (const width of [320, 390, 430]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 740 }, hasTouch: true, isMobile: true })

    test("a statement row's new account has room for the words in its boxes", async ({ page }) => {
      await gotoServerless(page, 'import', 'import-header')
      await page.getByTestId('import-tab-bank-imports').click()
      await page.getByTestId('bank-file-input').setInputFiles({
        name: 'statement-2026-12.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(STATEMENT),
      })
      await page.getByTestId('bank-target-account').selectOption('__create-account__')
      const name = page.getByTestId('account-select-name')
      await name.fill('')

      // What a box would need for its words, beside what it has inside its padding.
      const cut = await page.getByTestId('account-select-create').evaluate((card) =>
        [...card.querySelectorAll<HTMLInputElement>('input[placeholder]')].flatMap((box) => {
          const style = getComputedStyle(box)
          const pen = document.createElement('canvas').getContext('2d')!
          pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
          const needs = Math.ceil(pen.measureText(box.placeholder).width)
          const has =
            box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
          return needs > has ? [`${box.placeholder}: ${needs}px in ${has}px`] : []
        })
      )
      expect(cut).toEqual([])
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      ).toBe(0)
    })
  })
}
