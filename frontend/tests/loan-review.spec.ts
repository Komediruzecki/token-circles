/**
 * The review of a loan's payments against the Worker, on a 390 px phone with touch: link a
 * question, undo it, say "Not this loan", pick a payment, mark a month as paid another way, take a
 * run back, read the schedule's Paid column, then link payments from their own details
 * (tests/loan-review-flow.ts). Invented names and amounts.
 */
import { expect, test } from '@playwright/test'
import { linkLater, seedReview, walkReview } from './loan-review-flow'
import { E2E_BASE, firstProfileId } from './test-helpers'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

test("a loan's payments reviewed, press by press, against the Worker", async ({ page }) => {
  const ctx = page.context()
  const home = await firstProfileId(ctx)
  const created = await ctx.request.post(`${E2E_BASE}/api/profiles`, {
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(home) },
    data: { name: `Loan Review ${String(Date.now())}` },
  })
  expect(created.ok()).toBeTruthy()
  const profile = ((await created.json()) as { id: number }).id
  const loanId = await seedReview(async (path, body, pid) => {
    const res = await ctx.request.post(`${E2E_BASE}${path}`, {
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(pid) },
      data: body,
    })
    expect(res.ok(), await res.text()).toBeTruthy()
    return (await res.json()) as { id: number }
  }, profile)
  await ctx.addInitScript(
    ({ pid }) => {
      localStorage.setItem('finance_storage_mode', 'self-hosted')
      localStorage.setItem('darkMode', 'false')
      localStorage.setItem('currentProfileId', String(pid))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
    },
    { pid: profile }
  )
  await walkReview(page, loanId, E2E_BASE)
  await linkLater(page)
})
