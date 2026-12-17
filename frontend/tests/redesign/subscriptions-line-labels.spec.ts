/**
 * The Dashboard's bills and subscriptions line keeps every name, due cue and day node clear of
 * every other when several charges fall close together: no callout covers another callout, a node
 * or a date under the line, measured in the browser at each desktop width. At 360 px the phone
 * shows the same charges as a list, which must not scroll sideways.
 */
import { expect, test } from '@playwright/test'
import { E2E_BASE } from '../e2e-constants'
import { firstProfileId, login } from '../test-helpers'
import type { APIRequestContext, Locator } from '@playwright/test'

const SIZES = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]

/** Seven charges in nine days, two on one day: the crowd that used to print names over names. */
const CROWD = [
  { name: 'Sample Streamly Plus', amount: 12.99, day: 2 },
  { name: 'Sample Cloud Locker', amount: 2.99, day: 3 },
  { name: 'Sample Gym Membership', amount: 39, day: 4 },
  { name: 'Sample Music Family', amount: 16.99, day: 5 },
  { name: 'Sample Phone Line', amount: 25, day: 6 },
  { name: 'Sample Water Bill', amount: 31.5, day: 8 },
  { name: 'Sample News Digital', amount: 9.99, day: 8 },
  { name: 'Sample Parking Permit', amount: 18, day: 9 },
]

function dayAhead(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`
}

async function addBills(request: APIRequestContext, profileId: number): Promise<number[]> {
  // A run cut short by a wrangler restart can leave its bills behind; start from none of them.
  const listed = await request.get(`${E2E_BASE}/api/bills`, {
    headers: { 'X-Profile-Id': String(profileId) },
  })
  const names = new Set(CROWD.map((item) => item.name))
  for (const bill of (await listed.json()) as { id: number; name: string }[]) {
    if (names.has(bill.name)) {
      await request.delete(`${E2E_BASE}/api/bills/${bill.id}`, {
        headers: { 'X-Profile-Id': String(profileId) },
      })
    }
  }
  const ids: number[] = []
  for (const item of CROWD) {
    const res = await request.post(`${E2E_BASE}/api/bills`, {
      headers: { 'X-Profile-Id': String(profileId) },
      data: {
        name: item.name,
        amount: item.amount,
        dueDate: dayAhead(item.day),
        frequency: 'monthly',
        type: 'subscription',
        autopay: false,
      },
    })
    expect(res.ok(), `could not create ${item.name}: ${res.status()}`).toBeTruthy()
    ids.push(((await res.json()) as { id: number }).id)
  }
  return ids
}

/** Pairs of visible callout texts and nodes on the line whose boxes intersect. */
async function lineClashes(line: Locator): Promise<{ count: number; clashes: string[] }> {
  return line.evaluate((root) => {
    // Each callout line, each node and each date under the line.
    const parts = [
      ...root.querySelectorAll('[data-line-label] span, [data-line-tick], button'),
    ].filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    const boxes = parts.map((el) => {
      const r = el.getBoundingClientRect()
      return { text: (el.textContent ?? '').trim(), x: r.x, y: r.y, w: r.width, h: r.height }
    })
    const clashes: string[] = []
    const tol = 0.5
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!
        const b = boxes[j]!
        if (
          a.x < b.x + b.w - tol &&
          b.x < a.x + a.w - tol &&
          a.y < b.y + b.h - tol &&
          b.y < a.y + a.h - tol
        ) {
          clashes.push(`"${a.text}" x "${b.text}"`)
        }
      }
    }
    return { count: boxes.length, clashes }
  })
}

test.describe('subscriptions line labels never cover each other', () => {
  for (const size of SIZES) {
    test(`${size.width}x${size.height}: a crowded week keeps every callout clear`, async ({
      page,
    }) => {
      await page.setViewportSize(size)
      await page.addInitScript(() => {
        localStorage.setItem('dashboard_focus', 'subscriptions')
      })
      await login(page)
      const profileId = await firstProfileId(page)
      const ids = await addBills(page.request, profileId)
      try {
        // login() rendered the view before the bills existed; reload to read them.
        await page.reload()
        const line = page.getByTestId('subs-timeline-desktop')
        await expect(line).toBeVisible({ timeout: 30_000 })
        // Every crowd day has its node: a day with one charge names it in the node's label, a day
        // with more shows a count. The fixture profile's own bills may share a day with the crowd.
        const days = new Set(CROWD.map((item) => item.day)).size
        await expect(line.getByRole('button')).not.toHaveCount(0)
        expect(await line.getByRole('button').count()).toBeGreaterThanOrEqual(days)
        await expect(line.getByText(/^\d+ due/).first()).toBeAttached()
        const { count, clashes } = await lineClashes(line)
        expect(count).toBeGreaterThan(CROWD.length)
        expect(clashes).toEqual([])
        const fonts = await line.evaluate((root) =>
          [...root.querySelectorAll('[data-line-label] span')].map((el) =>
            parseFloat(window.getComputedStyle(el).fontSize)
          )
        )
        expect(Math.min(...fonts)).toBeGreaterThanOrEqual(12)
        const sideways = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth
        )
        expect(sideways).toBeLessThanOrEqual(0)
      } finally {
        for (const id of ids) {
          await page.request.delete(`${E2E_BASE}/api/bills/${id}`, {
            headers: { 'X-Profile-Id': String(profileId) },
          })
        }
      }
    })
  }

  test('360x800: the phone lists the crowd without the line and without sideways scroll', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await page.addInitScript(() => {
      localStorage.setItem('dashboard_focus', 'subscriptions')
    })
    await login(page)
    const profileId = await firstProfileId(page)
    const ids = await addBills(page.request, profileId)
    try {
      await page.reload()
      await expect(page.getByTestId('dashboard-subscriptions-view')).toBeVisible({
        timeout: 30_000,
      })
      await expect(page.getByText(CROWD[0]!.name).first()).toBeVisible()
      await expect(page.getByTestId('subs-timeline-desktop')).toBeHidden()
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      )
      expect(sideways).toBeLessThanOrEqual(0)
    } finally {
      for (const id of ids) {
        await page.request.delete(`${E2E_BASE}/api/bills/${id}`, {
          headers: { 'X-Profile-Id': String(profileId) },
        })
      }
    }
  })
})
