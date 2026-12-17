/**
 * "Not named yet" has no Edit, Lend or Borrow on its row, so on a wide screen its amount stood
 * further right than every person's: each row sized its own actions column, and its had none. The
 * list now shares its columns between rows, so every row's amount ends on one line, at every width
 * from a phone to a wide desktop.
 *
 * Local-first (the IndexedDB router), on the demo's own people: the case adds its own nameless
 * loan rows in its own browser. Invented descriptions and amounts.
 */
import { expect, test } from '@playwright/test'
import { gotoServerless } from './test-helpers'
import type { Page } from '@playwright/test'

/** The setup wizard can open over local-first's demo: leave it each time it shows up. */
async function leaveOnboarding(page: Page): Promise<void> {
  await page.addLocatorHandler(page.getByTestId('onboarding-wizard'), async () => {
    await page.getByTestId('onboarding-skip').click()
    const confirm = page.getByTestId('confirm-accept')
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) await confirm.click()
  })
}

/** Two rows of a bank file under Borrowed with nobody named: what "Not named yet" holds. */
async function importBorrowedRows(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const spec = '/src/core/api.ts'
    const mod = (await import(/* @vite-ignore */ spec)) as {
      apiGet: (url: string) => Promise<unknown>
      apiPost: (url: string, body: unknown) => Promise<{ imported?: number }>
    }
    const accounts = (await mod.apiGet('/api/accounts')) as { name: string }[]
    const account = accounts[0]!.name
    const day = (back: number) => {
      const d = new Date()
      d.setDate(d.getDate() - back)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    const answer = await mod.apiPost('/api/import/execute', {
      rows: [
        [day(1), 'Cash for the market', '-30.00', 'Borrowed', account, 'Expense', '', ''],
        [day(0), 'Concert tickets', '-45.00', 'Borrowed', account, 'Expense', '', ''],
      ],
      mapping: {
        date: 0,
        description: 1,
        amount: 2,
        category: 3,
        means_of_payment: 4,
        type: 5,
        beneficiary: 6,
        payor: 7,
      },
      categoryTypes: { [account]: 'account', Borrowed: 'loan' },
      pickedCategoryTypes: ['Borrowed'],
      defaultCurrency: 'EUR',
      importId: 'borrowed-for-alignment',
    })
    if (answer.imported !== 2) throw new Error(`imported ${String(answer.imported)} rows, not 2`)
  })
}

/** The right edge of each row's amounts in the Open list, by row, in CSS pixels. */
function amountEdges(page: Page) {
  return page.getByTestId('people-open-rows').evaluate((list) =>
    [...list.querySelectorAll(':scope > li')].map((li) => {
      const amounts = li.querySelector(
        '[data-test-id="unnamed-row-balance"], [data-test-id="person-row-balance"]'
      )!
      const spans = [...amounts.children].map((s) => s.getBoundingClientRect())
      return {
        row: li.getAttribute('data-test-id'),
        name: li.querySelector('h3')?.textContent?.trim() ?? '',
        right: Math.max(...spans.map((r) => r.right)),
      }
    })
  )
}

// Phone, the shell's narrow and wide breakpoints either side, tablet and desktops.
const WIDTHS = [360, 480, 600, 601, 700, 768, 769, 900, 1024, 1280, 1440, 1920]

test('every amount in the Open list ends on one line, "Not named yet" too, at every width', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await page.setViewportSize({ width: 1280, height: 900 })
  await leaveOnboarding(page)
  await gotoServerless(page, 'people', 'page-people')

  // The demo's people with something open, and the rows that name nobody leading the list.
  await expect(page.getByTestId('person-edit-btn').first()).toBeVisible({ timeout: 15_000 })
  await importBorrowedRows(page)
  await expect(page.getByTestId('unnamed-row-item')).toBeVisible({ timeout: 15_000 })
  const rows = page.getByTestId('people-open-rows').locator(':scope > li')
  await expect(rows.first()).toHaveAttribute('data-test-id', 'unnamed-row-item')
  expect(await rows.count()).toBeGreaterThan(1)

  const misaligned: string[] = []
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 })
    // Laid out again at the new width before it is measured.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    )
    const [unnamed, ...people] = await amountEdges(page)
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
    if (sideways > 0) misaligned.push(`${width}px: the page scrolls ${sideways}px sideways`)
    expect(unnamed!.row).toBe('unnamed-row-item')
    for (const person of people) {
      const off = unnamed!.right - person.right
      if (Math.abs(off) > 0.5) {
        misaligned.push(
          `${width}px: "Not named yet" ends ${off.toFixed(1)}px from ${person.name}'s`
        )
      }
    }
  }
  expect(misaligned, 'amounts whose right edges differ, or a page wider than the screen').toEqual(
    []
  )
})
