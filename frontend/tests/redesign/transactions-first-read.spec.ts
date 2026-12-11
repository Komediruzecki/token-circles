import { expect, test } from '@playwright/test'
import { openGate, waitForApp } from './orbit-add-helpers'

/**
 * Transactions with the redesign gate open, when its first read of the list fails on the network:
 * it says so and offers to try again, and never that there are no transactions. Signed in as the
 * fixture account, whose seed has transactions.
 */

test.use({ viewport: { width: 1280, height: 720 } })

test('a first read that fails says the transactions did not load, and Try again reads them', async ({
  page,
}) => {
  const list = /\/api\/transactions(\?|$)/
  await page.route(list, (route) =>
    route.request().method() === 'GET' ? route.abort('internetdisconnected') : route.fallback()
  )
  await openGate(page)
  await waitForApp(page, 'transactions')

  const failed = page.getByTestId('transactions-load-failed')
  await expect(failed).toBeVisible()
  await expect(failed).toContainText('Transactions did not load.')
  await expect(failed).toContainText('Check your connection and try again.')
  await expect(page.getByTestId('transactions-empty')).toHaveCount(0)
  await expect(page.getByText('No transactions yet')).toHaveCount(0)

  await page.unroute(list)
  await failed.getByRole('button', { name: 'Try again' }).click()
  await expect(failed).toHaveCount(0)
  await expect(page.getByTestId('transactions-empty')).toHaveCount(0)
  await expect(page.getByTestId('transactions-row').first()).toBeVisible()
})
