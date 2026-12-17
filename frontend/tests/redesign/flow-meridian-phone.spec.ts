import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../test-helpers'

/**
 * Counterparties' Flow Meridian fits its 360 px on a phone however many payees there are.
 *
 * It drew up to seven rows of 38 px, and with more payees than that the footer's "+N more in
 * list" wrapped to a second line: 362 px at 360 and 390 px wide, past the budget
 * wave3d-counterparties holds it to. That spec only passed while the example data had few
 * payees. Here the example profile gets ten payees of its own, so the chart is always full.
 * On a phone it now draws five rows, each a 44 px touch target, and counts the rest.
 */

// Paid under Utilities, so each is an organisation on the Overview, not a shop.
const PAYEES = [
  'Orchard Lane Water',
  'Copperleaf Heating',
  'Halcyon District Energy',
  'Brindle Street Waste',
  'Saltmarsh Sewerage',
  'Juniper Grid Services',
  'Northgate Telecom',
  'Pebble Cove Utilities',
  'Tidewater Meter Co',
  'Ashgrove Power',
]

for (const vp of [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
]) {
  test.describe(`Flow Meridian at ${vp.width} px`, () => {
    test.use({
      viewport: vp,
      hasTouch: true,
      isMobile: true,
      storageState: { cookies: [], origins: [] },
    })

    test('fits under 360 px with ten payees, in 44 px rows, and counts the rest', async ({
      page,
    }) => {
      test.setTimeout(90_000)
      await page.addInitScript(() => {
        localStorage.setItem('finance_onboarding:local', 'skipped')
      })
      await page.goto(`${E2E_BASE}/?demo=mid#counterparties`, { waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('cp-kpi-strip')).toBeVisible({ timeout: 60_000 })

      await page.evaluate(async (payees) => {
        const apiPath = '/src/core/api.ts'
        const mod = (await import(/* @vite-ignore */ apiPath)) as {
          apiGet: <T>(url: string) => Promise<T>
          apiPost: <T>(url: string, body: unknown) => Promise<T>
        }
        const accounts = await mod.apiGet<Array<{ id: number }>>('/api/accounts')
        const categories =
          await mod.apiGet<Array<{ id: number; name: string; type: string }>>('/api/categories')
        const utilities = categories.find((c) => c.name === 'Utilities')?.id ?? null
        const now = new Date()
        const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
        for (const [i, payee] of payees.entries()) {
          await mod.apiPost('/api/transactions', {
            description: `Card payment ${payee}`,
            amount: 900 + i * 37,
            type: 'expense',
            date,
            beneficiary: payee,
            payor: '',
            account_id: accounts[0]?.id,
            category_id: utilities,
          })
        }
      }, PAYEES)
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(page.getByTestId('cp-kpi-strip')).toBeVisible({ timeout: 60_000 })

      const meridian = page.getByTestId('flow-meridian')
      const footer = page.getByTestId('meridian-footer')
      await expect(footer).toContainText(/\+\d+ more in list/, { timeout: 15_000 })
      const box = await meridian.boundingBox()
      expect(box).not.toBeNull()
      expect(box!.height).toBeLessThan(360)

      const rows = page.getByTestId('meridian-row')
      await expect(rows).toHaveCount(5)
      for (const handle of await page.getByTestId('meridian-row-btn').all()) {
        const target = await handle.boundingBox()
        expect(target!.height).toBeGreaterThanOrEqual(44)
      }
    })
  })
}
