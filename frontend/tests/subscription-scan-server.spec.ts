/**
 * Server-mode subscription scan (the path that regressed on prod).
 *
 * The scan fetched /api/transactions as a bare array, but the worker/
 * self-hosted backend returns a paginated envelope { rows, total } — so in
 * server mode the scan silently analyzed an empty list and always reported
 * "No known subscriptions found". Serverless (bare arrays) passed every test.
 *
 * This spec drives the REAL broken path end-to-end: seed recurring Netflix/
 * Spotify charges into a fresh profile via the API (isolation-safe — never
 * touches the shared seeded profile), open Bills → Subscriptions → Scan
 * transactions, and expect detections from the envelope-shaped response.
 */
import { expect, test } from '@playwright/test'
import { atRest, E2E_BASE, firstProfileId } from './test-helpers'
import type { BrowserContext } from '@playwright/test'

const day = 24 * 60 * 60 * 1000
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString().slice(0, 10)

test.describe('subscription scan — server mode @smoke', () => {
  test('detects recurring charges from the paginated transactions envelope', async ({ page }) => {
    const ctx = page.context()

    // No sign-in here: the setup project saved a signed-in storageState and every context starts
    // from it, so ctx.request already carries the session cookie.
    const home = await firstProfileId(ctx)

    const res = await ctx.request.post(`${E2E_BASE}/api/profiles`, {
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(home) },
      data: { name: `Sub Scan Probe ${Date.now()}` },
    })
    expect(res.ok()).toBeTruthy()
    const profile = (await res.json()) as { id: number }

    // Three monthly Netflix charges + three monthly Spotify charges.
    const charges = [
      { description: 'Netflix', amount: 9.99, agoDays: 5 },
      { description: 'Netflix', amount: 9.99, agoDays: 35 },
      { description: 'Netflix', amount: 9.99, agoDays: 65 },
      { description: 'Spotify', amount: 10.99, agoDays: 8 },
      { description: 'Spotify', amount: 10.99, agoDays: 38 },
      { description: 'Spotify', amount: 10.99, agoDays: 68 },
    ]
    for (const c of charges) {
      const created = await ctx.request.post(`${E2E_BASE}/api/transactions`, {
        headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(profile.id) },
        data: {
          description: c.description,
          amount: c.amount,
          type: 'expense',
          date: iso(c.agoDays * day),
        },
      })
      expect(created.ok()).toBeTruthy()
    }

    // Sanity-pin the regression's precondition: in server mode this endpoint
    // returns the envelope, NOT a bare array. If this ever changes, the fix
    // under test is moot and this spec should be revisited.
    const txnsRes = await ctx.request.get(`${E2E_BASE}/api/transactions`, {
      headers: { 'X-Profile-Id': String(profile.id) },
    })
    const txnsBody = (await txnsRes.json()) as { rows?: unknown[] }
    expect(Array.isArray(txnsBody)).toBe(false)
    expect(Array.isArray(txnsBody.rows)).toBe(true)

    // The fixture account's setup wizard is finished on its record (global.setup.ts), so the
    // wizard does not cover the page.
    await ctx.addInitScript(
      ({ pid }) => {
        localStorage.setItem('finance_storage_mode', 'self-hosted')
        localStorage.setItem('darkMode', 'false')
        localStorage.setItem('currentProfileId', String(pid))
        sessionStorage.removeItem('tc:tab-profile')
        localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
      },
      { pid: profile.id }
    )
    await page.goto(`${E2E_BASE}/#bills`, { waitUntil: 'domcontentloaded', timeout: 30000 })

    await page.getByTestId('bills-tab-subscriptions').click()
    await page.getByTestId('scan-subscriptions-btn').click()
    await expect(page.getByTestId('sub-scan-modal')).toBeVisible({ timeout: 15000 })

    // The regression rendered the empty state here. With the envelope handled,
    // both seeded services must surface as detected rows.
    const rows = page.getByTestId('sub-scan-row')
    await expect(rows.filter({ hasText: 'Netflix' })).toHaveCount(1, { timeout: 15000 })
    await expect(rows.filter({ hasText: 'Spotify' })).toHaveCount(1)
    await expect(page.getByTestId('sub-scan-empty')).toHaveCount(0)
  })
})

/** A fresh profile of the fixture account, holding `charges`, and the app pointed at it. */
async function profileWith(
  ctx: BrowserContext,
  charges: { description: string; beneficiary?: string; amount: number; agoDays: number }[]
): Promise<number> {
  const home = await firstProfileId(ctx)
  const res = await ctx.request.post(`${E2E_BASE}/api/profiles`, {
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(home) },
    data: { name: `Sub Scan Height ${Date.now()}` },
  })
  expect(res.ok()).toBeTruthy()
  const profile = (await res.json()) as { id: number }
  for (const c of charges) {
    const created = await ctx.request.post(`${E2E_BASE}/api/transactions`, {
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(profile.id) },
      data: {
        description: c.description,
        beneficiary: c.beneficiary,
        amount: c.amount,
        type: 'expense',
        date: iso(c.agoDays * day),
      },
    })
    expect(created.ok()).toBeTruthy()
  }
  await ctx.addInitScript(
    ({ pid }) => {
      localStorage.setItem('finance_storage_mode', 'self-hosted')
      localStorage.setItem('darkMode', 'false')
      localStorage.setItem('currentProfileId', String(pid))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
    },
    { pid: profile.id }
  )
  return profile.id
}

// maff, 19 Nov: on a full-screen desktop the scan ran from the top of the screen to the bottom.
test.describe('the subscription scan modal on a tall screen @smoke', () => {
  test('stays 720 px at most, with its header and actions in view and the list scrolling between', async ({
    page,
  }) => {
    // 48 writes to seed, and the scan opened at three sizes.
    test.setTimeout(150_000)
    // Sixteen regular payments to payees the catalogue has no name for: more rows than fit. Named
    // by word, not number: the scan reads "Club 01" and "Club 02" as one payee.
    const payees = [
      'Alder',
      'Birch',
      'Cedar',
      'Elm',
      'Fir',
      'Hazel',
      'Juniper',
      'Larch',
      'Maple',
      'Oak',
      'Pine',
      'Rowan',
      'Spruce',
      'Willow',
      'Yew',
      'Poplar',
    ].map((tree) => `Example ${tree} Club`)
    await profileWith(
      page.context(),
      payees.flatMap((beneficiary, i) =>
        [65, 35, 5].map((agoDays) => ({
          description: 'MEMBERSHIP',
          beneficiary,
          amount: 20 + i,
          agoDays,
        }))
      )
    )

    for (const size of [
      { width: 2560, height: 1440, cap: 720 },
      { width: 1920, height: 1080, cap: 720 },
      { width: 390, height: 844, cap: 844 - 32 },
    ]) {
      await page.setViewportSize({ width: size.width, height: size.height })
      await page.goto(`${E2E_BASE}/#bills`, { waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.getByTestId('bills-tab-subscriptions').click()
      await page.getByTestId('scan-subscriptions-btn').click()
      const modal = page.getByTestId('sub-scan-modal')
      await expect(modal).toBeVisible({ timeout: 15000 })
      await expect(page.getByTestId('sub-scan-row')).toHaveCount(16, { timeout: 15000 })
      // Measured once it has risen into place: it opens 8 px low and a hair small.
      await expect
        .poll(() => modal.evaluate((el) => getComputedStyle(el).transform))
        .toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/)

      const box = (await modal.boundingBox())!
      expect(box.height, `${size.width}x${size.height}`).toBeLessThanOrEqual(size.cap + 0.5)
      const title = (await modal.locator('h2').boundingBox())!
      const add = page.getByTestId('sub-scan-add-btn')
      const before = (await add.boundingBox())!
      expect(title.y).toBeGreaterThanOrEqual(box.y)
      expect(before.y + before.height).toBeLessThanOrEqual(
        Math.min(box.y + box.height, size.height)
      )

      // Only the list scrolls: to its end, with the header and the add where they were.
      const list = page.getByTestId('sub-scan-scroll')
      const scrolls = await list.evaluate((el) => el.scrollHeight > el.clientHeight + 1)
      expect(scrolls, `the list scrolls at ${size.width}x${size.height}`).toBe(true)
      await list.evaluate((el) => {
        el.scrollTop = el.scrollHeight
      })
      expect((await add.boundingBox())!.y).toBeCloseTo(before.y, 0)
      expect((await modal.locator('h2').boundingBox())!.y).toBeCloseTo(title.y, 0)
      await expect(page.getByTestId('sub-scan-row').last()).toBeInViewport()
      // Closed, the overlay stays in the page, faded out and letting clicks through.
      await modal.getByRole('button', { name: 'Close' }).click()
      await expect
        .poll(() => modal.evaluate((el) => getComputedStyle(el.parentElement!).pointerEvents))
        .toBe('none')
    }
  })
})

// A bill the person named for what it is ("Rent") while the bank names the payee: the names share
// no word, so the scan never offers it on its own: a link teaches the bill the find's words, which
// may be anyone's. The person picks it behind Link to a bill, and the bill keeps the payee's words.
test.describe('a find that could be a bill the person has', () => {
  test('offers Rent behind Link to a bill at 360 px with no sideways scroll, and the bill keeps the payee', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const ctx = page.context()
    const pid = await profileWith(
      ctx,
      [95, 65, 35, 5].map((agoDays) => ({
        description: 'BRAMBLE LETTINGS LTD',
        amount: 950,
        agoDays,
      }))
    )
    // Set up today, so its first date is next month's, on the day the rent comes.
    const next = new Date(`${iso(5 * day)}T00:00:00Z`)
    next.setUTCMonth(next.getUTCMonth() + 1)
    const created = await ctx.request.post(`${E2E_BASE}/api/bills`, {
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(pid) },
      data: {
        name: 'Rent',
        amount: 950,
        frequency: 'monthly',
        dueDate: next.toISOString().slice(0, 10),
        type: 'bill',
      },
    })
    expect(created.ok()).toBeTruthy()
    const rent = ((await created.json()) as { id: number }).id

    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto(`${E2E_BASE}/#bills`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.getByTestId('bills-tab-subscriptions').click()
    await page.getByTestId('scan-subscriptions-btn').click()
    await expect(page.getByTestId('sub-scan-modal')).toBeVisible({ timeout: 15000 })

    const row = page.locator('[data-name="BRAMBLE LETTINGS LTD"]')
    await expect(row).toBeVisible({ timeout: 15000 })
    await expect(row.getByTestId('sub-scan-lookalike')).toHaveCount(0)
    await expect(row.getByTestId('sub-scan-row-checkbox')).not.toBeChecked()
    // In the menu in the row's corner, which opens inside the sheet and inside the screen. The sheet
    // grows out of the tap that opened it, so its sizes are read once it stands.
    await atRest(page)
    const corner = (await row.getByTestId('sub-scan-more').boundingBox())!
    expect(Math.round(corner.width)).toBeGreaterThanOrEqual(44)
    expect(Math.round(corner.height)).toBeGreaterThanOrEqual(44)
    await row.getByTestId('sub-scan-more').click()
    const pick = page.getByTestId('sub-scan-modal').getByTestId('sub-scan-pick-open')
    await expect(pick).toHaveText('Link to a bill')
    const item = (await pick.boundingBox())!
    expect(item.x).toBeGreaterThanOrEqual(0)
    expect(item.x + item.width).toBeLessThanOrEqual(360)
    await pick.click()
    const link = row.getByTestId('sub-scan-pick-bill')
    await expect(link).toHaveAccessibleName('Link to Rent')
    const box = (await link.boundingBox())!
    // Rounded, as the other phone specs read the 44 px rule: CI laid the button out at
    // 43.9996337890625 px, a sub-pixel short of the 44 px its CSS gives it.
    expect(Math.round(box.height)).toBeGreaterThanOrEqual(44)
    expect(box.x + box.width).toBeLessThanOrEqual(360)
    const sideways = await page.evaluate(() => {
      const scroll = document.querySelector('[data-test-id="sub-scan-scroll"]')!
      return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        list: scroll.scrollWidth - scroll.clientWidth,
      }
    })
    expect(sideways).toEqual({ page: 0, list: 0 })

    await link.click()
    await expect(row.getByTestId('sub-scan-meta')).toContainText('Tracked as Rent')
    // Nothing is left to choose on it, so no tick is drawn: the app's look for a tick once drew it.
    await expect(row.getByTestId('sub-scan-row-checkbox')).toBeHidden()
    const bill = await ctx.request.get(`${E2E_BASE}/api/bills/${String(rent)}`, {
      headers: { 'X-Profile-Id': String(pid) },
    })
    expect(((await bill.json()) as { payee_pattern: string }).payee_pattern).toBe(
      'bramble lettings'
    )
  })
})
