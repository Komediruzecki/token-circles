import { expect, test } from '@playwright/test'
import { atRest, gotoServerless } from './test-helpers'

/**
 * A form taller than the window: its fields scroll and its buttons stay at the dialog's lower edge.
 * A sticky box is held inside its scroller's padding, so at `bottom: 0` the buttons stood 20 px too
 * high: over the last field once the form was scrolled down, with fields going by below them.
 */
test.describe('the buttons of a dialog taller than the window', () => {
  test.use({ viewport: { width: 1280, height: 400 } })

  test('stay at its lower edge, and cover no field at the end', async ({ page }) => {
    await gotoServerless(page, 'dashboard', 'dashboard-header')
    await page.evaluate(() => {
      window.location.hash = 'people'
    })
    await page.getByTestId('person-row-toggle').first().click()
    await page.getByTestId('person-panel-menu').click()
    await page.getByTestId('person-edit-btn').click()
    const dialog = page.locator('[role="dialog"][aria-modal="true"]')
    await expect(dialog).toBeVisible()
    await atRest(page)
    const read = () =>
      dialog.evaluate((el) => {
        const foot = el.querySelector('[class*="modalFooter"]')!
        const above = foot.previousElementSibling!.getBoundingClientRect().bottom
        const [box, at] = [el.getBoundingClientRect(), foot.getBoundingClientRect()]
        return {
          tall: el.scrollHeight - el.clientHeight,
          under: Math.round(box.bottom - 1 - at.bottom),
          room: Math.round(at.top - above),
        }
      })
    const top = await read()
    expect(top.tall, 'the form is taller than the dialog').toBeGreaterThan(40)
    expect(top.under, 'below the buttons, at the top').toBe(0)
    await dialog.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    const end = await read()
    expect(end.under, 'below the buttons, at the end').toBe(0)
    expect(end.room, 'between the last field and the buttons').toBeGreaterThanOrEqual(12)
  })
})
