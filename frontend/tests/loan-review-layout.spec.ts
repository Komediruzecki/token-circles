/**
 * The review of a loan's payments, measured: at 390, 360, 320, 768 and 1280 px, light and dark, against
 * the Worker. No sideways scroll, every button at least 44 px tall (the Paid cells' 32), a
 * question's block at most 150 px tall at 390, no text under 11 px, text at 4.5:1 or more, and
 * nothing cut at 320. With EVIDENCE_DIR set, each width and theme leaves a screenshot there.
 *
 * The loan has its bill ("NORTHWIND BANK"): the bank's payments on the plan are found, an older
 * text, another amount and an extra payment are asked about, and two months are paid by nothing.
 * Invented names and amounts.
 */
import { expect, test } from '@playwright/test'
import { monthDay } from './loan-review-flow'
import { E2E_BASE, firstProfileId } from './test-helpers'
import type { APIRequestContext, Page } from '@playwright/test'

const EVIDENCE_DIR = process.env.EVIDENCE_DIR

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

async function seed(
  request: APIRequestContext,
  home: number,
  tag: string
): Promise<{ profile: number; loan: number }> {
  const created = await request.post(`${E2E_BASE}/api/profiles`, {
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(home) },
    data: { name: `Loan Review Layout ${tag} ${String(Date.now())}` },
  })
  expect(created.ok()).toBeTruthy()
  const profile = ((await created.json()) as { id: number }).id
  const post = async (path: string, data: unknown) => {
    const res = await request.post(`${E2E_BASE}${path}`, {
      headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(profile) },
      data,
    })
    expect(res.ok(), await res.text()).toBeTruthy()
    return (await res.json()) as { id: number }
  }
  const back = new Date().getDate() >= 6 ? 23 : 24
  const loan = await post('/api/loans', {
    name: 'Sample car loan',
    principal: 18000,
    interest_rate: 0,
    term_months: 48,
    start_date: monthDay(-back, 6),
    rate_periods: [],
  })
  await post('/api/bills', {
    name: 'Sample car loan',
    amount: 375,
    dueDate: monthDay(0, 6),
    day_of_month: 6,
    frequency: 'monthly',
    type: 'bill',
    loan_id: loan.id,
    payee_pattern: 'northwind bank',
  })
  const charge = (date: string, description: string, amount: number) =>
    post('/api/transactions', { date, description, amount, type: 'expense' })
  await charge(monthDay(-back - 3, 2), 'Sample groceries', 41.3)
  for (let m = 0; m < 4; m++) await charge(monthDay(-back + m, 6), 'Rata za auto', 375)
  for (let m = 6; m < 10; m++) await charge(monthDay(-back + m, 6), 'NORTHWIND BANK LOAN 0091', 348)
  for (let m = 10; m <= back; m++)
    await charge(monthDay(-back + m, 6), 'NORTHWIND BANK LOAN 0091', 375)
  await charge(monthDay(-back + 12, 17), 'NORTHWIND BANK EXTRA PAYMENT 0091', 2000)
  return { profile, loan: loan.id }
}

/** A screenshot without the fixed bars and toasts, which a full page paints mid-page. */
async function shoot(
  page: Page,
  options: {
    path: string
    fullPage?: boolean
    clip?: { x: number; y: number; width: number; height: number }
  }
): Promise<void> {
  const hidden = await page.evaluate(() => {
    const marked: HTMLElement[] = []
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      const position = getComputedStyle(el).position
      if (position === 'fixed') {
        el.dataset.shotHidden = el.style.visibility
        el.style.visibility = 'hidden'
        marked.push(el)
      }
    }
    return marked.length
  })
  await page.screenshot(options)
  if (hidden > 0) {
    await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-shot-hidden]')) {
        el.style.visibility = el.dataset.shotHidden ?? ''
        delete el.dataset.shotHidden
      }
    })
  }
}

/** What the page does wrong at this width, as lines to report. */
async function faults(page: Page, width: number): Promise<string[]> {
  return page.evaluate((width) => {
    const out: string[] = []
    if (document.documentElement.scrollWidth > window.innerWidth) {
      out.push(
        `scrolls sideways by ${String(document.documentElement.scrollWidth - window.innerWidth)} px`
      )
    }
    const area = document.querySelector('[data-test-id="loan-review"]')
    if (!area) return ['no review on the page']
    for (const b of area.querySelectorAll<HTMLElement>('button, a')) {
      const box = b.getBoundingClientRect()
      if (box.width === 0) continue
      if (box.height < 44)
        out.push(`"${b.textContent?.trim() ?? ''}" is ${box.height.toFixed(0)} px tall`)
    }
    for (const f of area.querySelectorAll<HTMLElement>(
      '[data-test-id="loan-review-question-facts"]'
    )) {
      // One line of facts from 390 up; on a narrower screen a long one may take two.
      if (width >= 390 && f.getBoundingClientRect().height > 22) {
        const range = document.createRange()
        range.selectNodeContents(f)
        out.push(
          `"${f.textContent ?? ''}" wraps: ${range.getBoundingClientRect().width.toFixed(0)} px of text in ${f.getBoundingClientRect().width.toFixed(0)} px`
        )
      }
    }
    if (width === 390) {
      for (const q of area.querySelectorAll<HTMLElement>('[data-test-id="loan-review-question"]')) {
        const h = q.getBoundingClientRect().height
        if (h > 150) {
          const part = (id: string) =>
            q.querySelector(`[data-test-id="${id}"]`)?.getBoundingClientRect().height.toFixed(0)
          out.push(
            `a question is ${h.toFixed(0)} px tall (title ${String(part('loan-review-question-title'))}, facts ${String(part('loan-review-question-facts'))}, text ${String(part('loan-review-question-text'))}, buttons ${String(q.querySelector('[data-test-id="loan-review-link"]')?.parentElement?.getBoundingClientRect().height.toFixed(0))}): ${q.querySelector('h3')?.textContent ?? ''} | ${q.querySelector('[data-test-id="loan-review-question-facts"]')?.textContent ?? ''}`
          )
        }
      }
    }
    const lum = (c: string) => {
      const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0]
      const [r, g, b] = m.slice(0, 3).map((v) => {
        const s = v / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    const backgroundOf = (el: Element | null): string => {
      for (let at = el; at; at = at.parentElement) {
        const bg = getComputedStyle(at).backgroundColor
        if (bg && !bg.startsWith('rgba(0, 0, 0, 0)') && bg !== 'transparent') return bg
      }
      return getComputedStyle(document.body).backgroundColor
    }
    const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim()
      const el = node.parentElement
      if (!text || !el || el.closest('[aria-live]')) continue
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden' || el.getBoundingClientRect().width === 0) continue
      const size = parseFloat(style.fontSize)
      if (size < 11) out.push(`"${text}" is ${String(size)} px`)
      const [a, b] = [lum(style.color), lum(backgroundOf(el))]
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      if (ratio < 4.5) out.push(`"${text}" is ${ratio.toFixed(2)}:1`)
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow !== 'ellipsis') {
        if (style.overflow === 'hidden') out.push(`"${text}" is cut`)
      }
    }
    return [...new Set(out)]
  }, width)
}

for (const theme of ['light', 'dark'] as const) {
  test(`the review of a loan's payments fits, ${theme}`, async ({ page }) => {
    test.setTimeout(180_000)
    const context = page.context()
    // No chevron caught turning in a screenshot.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const home = await firstProfileId(context)
    const { profile, loan } = await seed(context.request, home, theme)
    await context.addInitScript(
      ({ pid, dark }) => {
        localStorage.setItem('finance_storage_mode', 'self-hosted')
        localStorage.setItem('finance-theme', dark ? 'dark' : 'light')
        localStorage.setItem('currentProfileId', String(pid))
        sessionStorage.removeItem('tc:tab-profile')
        localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
      },
      { pid: profile, dark: theme === 'dark' }
    )
    await page.goto(`${E2E_BASE}/#loans/${String(loan)}/schedule?review=1`, {
      waitUntil: 'domcontentloaded',
    })
    await expect(page.getByTestId('loan-review-card')).toBeVisible({ timeout: 30_000 })
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe(theme)
    await expect(page.getByTestId('loan-review-question')).toHaveCount(3)
    for (const width of [390, 360, 320, 768, 1280]) {
      await page.setViewportSize({ width, height: width < 700 ? 844 : 900 })
      await page.getByTestId('loan-review-card').scrollIntoViewIfNeeded()
      expect(await faults(page, width), `at ${String(width)} px, ${theme}`).toEqual([])
      if (EVIDENCE_DIR) {
        await shoot(page, {
          path: `${EVIDENCE_DIR}/loan-review-${String(width)}-${theme}.png`,
          fullPage: true,
        })
      }
    }
    // Opened: a question's payments, the found ones, the months nothing pays, the runs.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByTestId('loan-review-question-open').first().click()
    await page.getByTestId('loan-review-found-open').click()
    await page.getByTestId('loan-review-missing-open').click()
    expect(await faults(page, 0), `opened, ${theme}`).toEqual([])
    if (EVIDENCE_DIR) {
      await shoot(page, {
        path: `${EVIDENCE_DIR}/loan-review-390-${theme}-open.png`,
        fullPage: true,
      })
    }
    // The schedule's Paid column, once the found payments are linked.
    await page.getByTestId('loan-review-found-link').click()
    await expect(page.getByTestId('loan-review-found')).toHaveCount(0)
    await expect(
      page.locator('[data-test-id="loans-schedule-paid"] [data-paid="paid"]').first()
    ).toBeVisible()
    // Linked, one run a row with what it holds and when it was linked, at 390 and 320.
    await page.getByTestId('loan-review-runs-open').click()
    await expect(page.getByTestId('loan-review-run')).toHaveCount(1)
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await page.getByTestId('loan-review-runs').scrollIntoViewIfNeeded()
      expect(await faults(page, 0), `Linked at ${String(width)} px, ${theme}`).toEqual([])
      // Take back on the right, level with what the run holds.
      const level = await page.getByTestId('loan-review-run').evaluateAll((rows) =>
        rows.map((row) => {
          const text = row.querySelector('[data-test-id="loan-review-run-title"]')!
          const button = row.querySelector('[data-test-id="loan-review-take-back"]')!
          const [t, b] = [text.getBoundingClientRect(), button.getBoundingClientRect()]
          const r = row.getBoundingClientRect()
          return b.left > r.left + r.width / 2 && b.top < t.bottom
        })
      )
      expect(level, `Take back beside the run at ${String(width)} px, ${theme}`).not.toContain(
        false
      )
      if (EVIDENCE_DIR) {
        await shoot(page, { path: `${EVIDENCE_DIR}/loan-linked-${String(width)}-${theme}.png` })
      }
    }
    // Pick a payment says which month and what was due, and fits at 320.
    await page.getByTestId('loan-review-pick').first().click()
    const pick = page.getByTestId('loan-pick-sheet')
    await expect(pick.getByTestId('loan-pick-due')).toBeVisible()
    expect(
      await pick.evaluate((el) => el.scrollWidth - el.clientWidth),
      `Pick a payment scrolls sideways at 320, ${theme}`
    ).toBeLessThanOrEqual(0)
    if (EVIDENCE_DIR) await page.screenshot({ path: `${EVIDENCE_DIR}/loan-pick-320-${theme}.png` })
    await page.keyboard.press('Escape')
    await expect(pick).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByTestId('loans-schedule-table').scrollIntoViewIfNeeded()
    if (EVIDENCE_DIR) {
      // The table's place on the page, not in the window: the clip is of the full page.
      const box = await page.getByTestId('loans-schedule-table').evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { y: r.top + window.scrollY, height: r.height }
      })
      await shoot(page, {
        path: `${EVIDENCE_DIR}/loan-paid-390-${theme}.png`,
        fullPage: true,
        clip: {
          x: 0,
          y: Math.max(0, box.y - 16),
          width: 390,
          height: Math.min(box.height + 32, 640),
        },
      })
    }
  })
}
