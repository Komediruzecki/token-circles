/**
 * The Transactions list loads as it is read: no pages to click through. It asks for the next page
 * (`GET /api/transactions?keyset=1`) as the end of what it holds nears, one request at a time,
 * renders only the rows near the screen, and keeps what the person is looking at where it is.
 *
 * Each case gets a profile of its own on the fixture account, filled with invented entries in one
 * INSERT into the local D1 (or, for local-first, straight into the browser's IndexedDB), so a case
 * can hold thousands of rows without thousands of API calls. Entries go back three a day from
 * 28 November 2026, and the list shows them in order: "Sample entry 1" is the newest, every tenth
 * is income. The period is set to All time, as the entries span years.
 */
import { expect, test } from '@playwright/test'
import { sql } from './db'
import { caseStamp, leaveOnboarding, newCloudProfile } from './form-errors-helpers'
import { E2E_BASE, firstProfileId, gotoServerless, login, navigateToRoute } from './test-helpers'
import type { CDPSession, Page, Request } from '@playwright/test'

// In order, in one worker: each case writes thousands of rows straight into the local D1, and a
// write that lands while another case's page is mid-request can fail that request (SQLite lets
// one writer in at a time). Retries still run case by case.
test.describe.configure({ mode: 'default' })

const WIDTHS = [
  { label: 'phone 360', width: 360, height: 740, phone: true },
  { label: 'phone 390', width: 390, height: 844, phone: true },
  { label: 'desktop 1024', width: 1024, height: 768, phone: false },
  { label: 'desktop 1280', width: 1280, height: 800, phone: false },
]

/** The first page and every page after it. */
const PAGE = 50

const ledger = (page: Page) => page.getByTestId('page-transactions')
const rows = (page: Page) => ledger(page).getByTestId('transactions-row')
const busy = (page: Page) => ledger(page).locator('[aria-busy="true"]')
const entry = (page: Page, n: number) =>
  ledger(page)
    .getByTestId('transactions-cell-description')
    .getByText(`Sample entry ${String(n)}`, { exact: true })

/**
 * `count` invented entries in the profile, entry 1 the newest, each on an account of the profile's
 * own and in one of the categories a new profile starts with, as the edit form asks.
 */
async function seedCloudRows(profileId: number, count: number): Promise<void> {
  const pid = String(profileId)
  // One call, two statements. The entries go in oldest first, so ids grow with the date and a
  // day's entries list in number order.
  await sql(
    `INSERT INTO accounts (profile_id, name, type, currency)
       VALUES (${pid}, 'Everyday account', 'giro', 'EUR');
     WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < ${String(count)})
     INSERT INTO transactions
       (profile_id, description, amount, amount_local, currency, exchange_rate, date, type,
        category_id, account_id)
     SELECT ${pid}, 'Sample entry ' || n, 4 + (n % 37), 4 + (n % 37), 'EUR', 1,
            date('2026-11-28', '-' || ((n - 1) / 3) || ' days'),
            CASE WHEN n % 10 = 0 THEN 'income' ELSE 'expense' END,
            (SELECT c.id FROM categories c WHERE c.profile_id = ${pid}
               AND c.type = CASE WHEN n % 10 = 0 THEN 'income' ELSE 'expense' END
             ORDER BY c.id LIMIT 1),
            (SELECT a.id FROM accounts a WHERE a.profile_id = ${pid} ORDER BY a.id LIMIT 1)
     FROM seq ORDER BY n DESC`
  )
}

/** The Entries figure above the list reads `n`. */
async function expectEntries(page: Page, n: number): Promise<void> {
  await expect(
    ledger(page).getByTestId('tx-kpi-entries').locator('[class*="kpiValue"]')
  ).toHaveText(String(n))
}

/** The date entry `n` carries. */
function dateOf(n: number): string {
  const day = new Date(Date.UTC(2026, 10, 28))
  day.setUTCDate(day.getUTCDate() - Math.floor((n - 1) / 3))
  return day.toISOString().slice(0, 10)
}

async function allTime(page: Page): Promise<void> {
  await ledger(page).getByTestId('period-label').click()
  await page.getByTestId('period-pill-all').click()
  // The picker hands the focus back to the period button as it closes, which scrolls the page to
  // that button: a case that scrolled before then would find itself back at the top.
  await expect(page.getByRole('dialog', { name: 'Choose period' })).toBeHidden()
  await expect(rows(page).first()).toContainText('Sample entry 1')
  await expect(busy(page)).toHaveCount(0)
}

/** Opens the list on a profile of the case's own, holding `count` entries. */
async function openCloud(page: Page, count: number): Promise<number> {
  const profileId = await newCloudProfile(page, `Scroll ${caseStamp()}`)
  await seedCloudRows(profileId, count)
  await page.addInitScript(
    ({ pid }) => {
      localStorage.setItem('currentProfileId', String(pid))
      sessionStorage.removeItem('tc:tab-profile')
      localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
    },
    { pid: profileId }
  )
  await leaveOnboarding(page)
  await login(page)
  await navigateToRoute(page, 'transactions')
  await allTime(page)
  return profileId
}

async function removeProfile(page: Page, profileId: number | undefined): Promise<void> {
  if (profileId === undefined) return
  const headers = { 'X-Profile-Id': String(await firstProfileId(page)) }
  await page.request.delete(`${E2E_BASE}/api/profiles/${String(profileId)}`, { headers })
}

interface PageReads {
  started: number
  inFlight: number
  most: number
  cursors: string[]
  /** Counts from here on: the most out at once among requests started from now. */
  restart: () => void
}

const isPageRead = (request: Request) => {
  const url = new URL(request.url())
  return url.pathname === '/api/transactions' && url.searchParams.get('keyset') === '1'
}

/** Counts the list's page requests, and the most that were out at once. */
function watchPageReads(page: Page): PageReads {
  const reads: PageReads = {
    started: 0,
    inFlight: 0,
    most: 0,
    cursors: [],
    restart: () => {
      reads.most = reads.inFlight
      reads.cursors = []
    },
  }
  page.on('request', (request) => {
    if (!isPageRead(request)) return
    reads.started += 1
    reads.inFlight += 1
    reads.most = Math.max(reads.most, reads.inFlight)
    reads.cursors.push(new URL(request.url()).searchParams.get('cursor') ?? '')
  })
  const settle = (request: Request) => {
    if (isPageRead(request)) reads.inFlight -= 1
  }
  page.on('requestfinished', settle)
  page.on('requestfailed', settle)
  return reads
}

/** Holds every page after the first until `release` is called. */
async function holdNextPages(page: Page): Promise<{ hold: () => void; release: () => void }> {
  let holding = false
  let waiting: (() => void)[] = []
  await page.route(
    (url) => url.pathname === '/api/transactions' && url.searchParams.get('keyset') === '1',
    async (route) => {
      const url = new URL(route.request().url())
      if (holding && url.searchParams.get('cursor')) {
        await new Promise<void>((resolve) => waiting.push(resolve))
      }
      await route.continue()
    }
  )
  return {
    hold: () => {
      holding = true
    },
    release: () => {
      holding = false
      for (const go of waiting) go()
      waiting = []
    },
  }
}

interface Seen {
  n: number
  top: number
}

/** The first entry whose top edge is at or below `line` pixels down the screen. */
function entryBelow(page: Page, line: number): Promise<Seen | null> {
  return page.evaluate((y) => {
    const list = document.querySelectorAll<HTMLElement>(
      '[data-test-id="page-transactions"] [data-test-id="transactions-row"]'
    )
    let best: { n: number; top: number } | null = null
    for (const row of list) {
      const top = row.getBoundingClientRect().top
      const text = row.querySelector('[data-test-id="transactions-cell-description"]')?.textContent
      const match = /^Sample entry (\d+)$/.exec(text?.trim() ?? '')
      if (!match || top < y) continue
      if (!best || top < best.top) best = { n: Number(match[1]), top }
    }
    return best
  }, line)
}

/** Where entry `n`'s top edge is on screen, or null when it is not rendered. */
function topOf(page: Page, n: number): Promise<number | null> {
  return page.evaluate((wanted) => {
    const list = document.querySelectorAll<HTMLElement>(
      '[data-test-id="page-transactions"] [data-test-id="transactions-row"]'
    )
    for (const row of list) {
      const text = row.querySelector('[data-test-id="transactions-cell-description"]')?.textContent
      if (text?.trim() === `Sample entry ${String(wanted)}`) return row.getBoundingClientRect().top
    }
    return null
  }, n)
}

const frames = (page: Page, count = 2) =>
  page.evaluate(async (n) => {
    for (let i = 0; i < n; i += 1) await new Promise((r) => requestAnimationFrame(r))
  }, count)

/** Whether two boxes are apart by at least `gap` pixels, across or up and down. */
function apart(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  gap: number
): boolean {
  return (
    a.x + a.width + gap <= b.x ||
    b.x + b.width + gap <= a.x ||
    a.y + a.height + gap <= b.y ||
    b.y + b.height + gap <= a.y
  )
}

/** Whether focus is anywhere inside the phone list. */
const insideList = (page: Page) =>
  page.evaluate(() =>
    Boolean(document.activeElement?.closest('[data-test-id="transactions-mobile-list"]'))
  )

/** Puts focus on the row of entry `n`, as the arrows would. */
async function focusRowOf(page: Page, n: number): Promise<void> {
  await entry(page, n).evaluate((el) => {
    el.closest<HTMLElement>('[data-test-id="transactions-row"]')?.focus()
  })
}

/** The entry number of the row that has focus, or -1 when focus is not on a row. */
const focusedEntry = (page: Page) =>
  page.evaluate(() => {
    const row = document.activeElement?.closest('[data-test-id="transactions-row"]')
    const text = row?.querySelector('[data-test-id="transactions-cell-description"]')?.textContent
    const match = /^Sample entry (\d+)/.exec(text?.trim() ?? '')
    return match ? Number(match[1]) : -1
  })

/**
 * Puts the row whose description reads `label` mid-screen, if it is rendered. Found and scrolled to
 * in one step: between a count and a later scroll, a page landing or the list letting rows go can
 * take the row out of the DOM, and a locator would wait for it forever.
 */
const centreOn = (page: Page, label: string) =>
  page.evaluate((text) => {
    const cells = document.querySelectorAll(
      '[data-test-id="page-transactions"] [data-test-id="transactions-cell-description"]'
    )
    for (const cell of cells) {
      const hit = [cell, ...cell.querySelectorAll('*')].find(
        (el) => el.textContent?.trim() === text
      )
      if (hit) {
        hit.scrollIntoView({ block: 'center' })
        return true
      }
    }
    return false
  }, label)

/** Scrolls a screen at a time, down (1) or up (-1), until the row reading `label` is mid-screen. */
async function scrollToRow(page: Page, label: string, direction: 1 | -1): Promise<void> {
  for (let i = 0; i < 200 && !(await centreOn(page, label)); i += 1) {
    await page.evaluate((way) => {
      window.scrollBy(0, way * window.innerHeight)
    }, direction)
    await frames(page)
    await expect(busy(page)).toHaveCount(0)
  }
  await frames(page, 3)
  await expect(busy(page)).toHaveCount(0)
}

/** Scrolls down until entry `n` is mid-screen. */
async function scrollToEntry(page: Page, n: number): Promise<void> {
  await scrollToRow(page, `Sample entry ${String(n)}`, 1)
  await expect(entry(page, n)).toBeInViewport()
}

/** The description of the row after the one reading `label`, in list order. */
const rowAfter = (page: Page, label: string) =>
  page.evaluate((text) => {
    const list = [
      ...document.querySelectorAll(
        '[data-test-id="page-transactions"] [data-test-id="transactions-row"]'
      ),
    ].map((row) =>
      row.querySelector('[data-test-id="transactions-cell-description"]')?.textContent?.trim()
    )
    const at = list.findIndex((line) => line?.startsWith(text))
    return at >= 0 ? (list[at + 1] ?? null) : null
  }, label)

const renderedRows = (page: Page) => rows(page).count()

for (const screen of WIDTHS) {
  test.describe(`Transactions infinite list, ${screen.label}`, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } })

    let profileId: number | undefined
    test.afterEach(async ({ page }) => {
      await removeProfile(page, profileId)
      profileId = undefined
    })

    test('loads the next page as the end nears, with placeholder rows while it comes', async ({
      page,
    }) => {
      const pages = await holdNextPages(page)
      profileId = await openCloud(page, 300)
      await expectEntries(page, 300)
      // The first page only: no pager, and nothing past entry 50.
      await expect(ledger(page).getByTestId('transactions-pagination')).toHaveCount(0)
      await expect(entry(page, PAGE + 1)).toHaveCount(0)

      pages.hold()
      await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight)
      })
      await expect(ledger(page).getByTestId('transactions-skeleton').first()).toBeVisible()
      await expect(busy(page)).toHaveCount(1)
      pages.release()

      // In: the rows are there and nothing is loading. (The placeholders stay at the end while
      // more entries follow: they are where the next page will go.)
      await expect(entry(page, PAGE + 1)).toBeAttached()
      await expect(busy(page)).toHaveCount(0)
      await expect(ledger(page).getByTestId('transactions-live')).toHaveText(
        'Loaded 50 more entries.'
      )
    })

    test('keeps what is on screen in place when a page loads below it or above it', async ({
      page,
    }) => {
      const pages = await holdNextPages(page)
      profileId = await openCloud(page, 400)
      const line = screen.height * 0.4

      // Below: the next page arrives while the end of the first one is on screen.
      await scrollToEntry(page, 45)
      pages.hold()
      await page.evaluate(() => {
        window.scrollBy(0, 200)
      })
      await expect(ledger(page).getByTestId('transactions-skeleton').first()).toBeAttached()
      const before = await entryBelow(page, line)
      expect(before).not.toBeNull()
      pages.release()
      await expect(entry(page, PAGE + 1)).toBeAttached()
      await expect(busy(page)).toHaveCount(0)
      await frames(page)
      expect(await topOf(page, before!.n)).toBeCloseTo(before!.top, 0)

      // Above: a write elsewhere refetches the stretch on screen, and an entry made meanwhile
      // lands above it. What is on screen stays put; the list holds one entry more.
      await scrollToEntry(page, 160)
      const seen = await entryBelow(page, line)
      expect(seen).not.toBeNull()
      await sql(
        `INSERT INTO transactions
           (profile_id, description, amount, amount_local, currency, exchange_rate, date, type)
         VALUES (${String(profileId)}, 'Made in another tab', 12, 12, 'EUR', 1,
                 '${dateOf(seen!.n - 40)}', 'expense')`
      )
      const me = (await (await page.request.get(`${E2E_BASE}/api/auth/me`)).json()) as {
        id: number
      }
      // What another tab of this account says after a write (core/tabSync.ts).
      await page.evaluate(
        ({ owner, pid }) => {
          const channel = new BroadcastChannel(`tc-writes:${owner}`)
          channel.postMessage({
            kind: 'tc-write',
            owner,
            profileId: pid,
            profileIds: [pid],
            tags: ['transactions'],
          })
          channel.close()
        },
        { owner: `account-${String(me.id)}`, pid: profileId }
      )
      await expectEntries(page, 401)
      await expect(busy(page)).toHaveCount(0)
      await frames(page)
      expect(await topOf(page, seen!.n)).toBeCloseTo(seen!.top, 0)
      // The entry made in the other tab is in the list above, first of its day: newest first, and
      // on one day the highest id first.
      await scrollToRow(page, 'Made in another tab', -1)
      await expect(
        ledger(page)
          .getByTestId('transactions-cell-description')
          .getByText('Made in another tab', { exact: true })
      ).toBeInViewport()
      const firstOfDay = 3 * Math.floor((seen!.n - 41) / 3) + 1
      expect(await rowAfter(page, 'Made in another tab')).toMatch(
        new RegExp(`^Sample entry ${String(firstOfDay)}(?!\\d)`)
      )
    })

    test('a fling loads one page at a time and renders a bounded number of rows', async ({
      page,
    }) => {
      const reads = watchPageReads(page)
      profileId = await openCloud(page, 2000)
      // The first read of the month the page opens on was cancelled for All time's: counted from
      // here, the fling's own requests.
      await expect.poll(() => reads.inFlight).toBe(0)
      reads.restart()

      // Jump to the end of what is loaded on every frame for three seconds: a harder fling than
      // a finger or a dragged scrollbar can make.
      const most = await page.evaluate(async () => {
        let mostRows = 0
        const end = performance.now() + 3000
        while (performance.now() < end) {
          window.scrollTo(0, document.documentElement.scrollHeight)
          await new Promise((r) => requestAnimationFrame(r))
          mostRows = Math.max(
            mostRows,
            document.querySelectorAll(
              '[data-test-id="page-transactions"] [data-test-id="transactions-row"]'
            ).length
          )
        }
        return mostRows
      })
      await expect(busy(page)).toHaveCount(0)

      const asked = reads.cursors
      test.info().annotations.push({
        type: 'fling',
        description: `${String(asked.length)} page requests in 3 s, at most ${String(reads.most)} at once, at most ${String(most)} rows rendered`,
      })
      expect(asked.length).toBeGreaterThan(1)
      expect(reads.most).toBe(1)
      // Each page asked for once.
      expect(new Set(asked).size).toBe(asked.length)
      expect(most).toBeLessThan(100)
      expect(await renderedRows(page)).toBeLessThan(100)
    })

    test('opening an entry and closing it, or saving an edit, leaves the list where it was', async ({
      page,
    }) => {
      profileId = await openCloud(page, 400)
      await scrollToEntry(page, 130)
      const line = screen.height * 0.35
      const seen = await entryBelow(page, line)
      expect(seen).not.toBeNull()

      await entry(page, seen!.n).click()
      await expect(page.getByTestId('tx-detail-drawer')).toBeVisible()
      await page.getByTestId('tx-drawer-close').click()
      await expect(page.getByTestId('tx-detail-drawer')).toBeHidden()
      await frames(page)
      expect(await topOf(page, seen!.n)).toBeCloseTo(seen!.top, 0)

      await entry(page, seen!.n + 1).click()
      await expect(page.getByTestId('tx-detail-drawer')).toBeVisible()
      await page.getByTestId('tx-notes').fill('Checked against the receipt')
      await page.getByTestId('tx-save-btn').click()
      await expect(page.getByTestId('tx-detail-drawer')).toBeHidden()
      await expect(busy(page)).toHaveCount(0)
      await frames(page, 4)
      expect(await topOf(page, seen!.n)).toBeCloseTo(seen!.top, 0)
    })

    test('back and forward return to the same place in the list', async ({ page }) => {
      profileId = await openCloud(page, 400)
      await scrollToEntry(page, 150)
      const seen = await entryBelow(page, screen.height * 0.35)
      expect(seen).not.toBeNull()

      await page.evaluate(() => {
        window.location.hash = '#dashboard'
      })
      await expect(page.getByTestId('dashboard-header')).toBeVisible()
      await page.goBack()
      await expect(ledger(page)).toBeVisible()
      await expect.poll(() => topOf(page, seen!.n)).toBeCloseTo(seen!.top, 0)

      await page.goForward()
      await expect(page.getByTestId('dashboard-header')).toBeVisible()
      await page.goBack()
      await expect.poll(() => topOf(page, seen!.n)).toBeCloseTo(seen!.top, 0)
    })

    test('a new filter starts the list from its top', async ({ page }) => {
      profileId = await openCloud(page, 400)
      await scrollToEntry(page, 150)

      await ledger(page).getByTestId('tx-filter-income').click()
      await expect(rows(page).first()).toContainText('Sample entry 10')
      await expect(busy(page)).toHaveCount(0)
      const top = await rows(page)
        .first()
        .evaluate((el) => el.getBoundingClientRect().top)
      expect(top).toBeGreaterThan(0)
      expect(top).toBeLessThan(screen.height)
      await expectEntries(page, 40)
    })

    test('Back to top returns to the newest entry, from the keyboard too', async ({ page }) => {
      profileId = await openCloud(page, 400)
      const back = page.getByTestId('transactions-back-to-top')
      await expect(back).toBeHidden()
      await scrollToEntry(page, 120)
      await expect(back).toBeVisible()

      // It never covers the add button.
      const button = await back.boundingBox()
      const add = await page.getByTestId('orbit-add-btn').boundingBox()
      if (button && add) {
        const apart =
          button.x + button.width <= add.x ||
          add.x + add.width <= button.x ||
          button.y + button.height <= add.y ||
          add.y + add.height <= button.y
        expect(apart, 'Back to top overlaps the add button').toBe(true)
      }

      await back.focus()
      await page.keyboard.press('Enter')
      await expect(back).toBeHidden()
      await expect(entry(page, 1)).toBeInViewport()
      // Focus lands at the start of the list, not on the button that just went away.
      expect(
        await page.evaluate(() =>
          Boolean(
            document.activeElement?.closest('[data-test-id="page-transactions"]') &&
            document.activeElement !== document.body
          )
        )
      ).toBe(true)
    })

    test('the keyboard reaches rows past the first page', async ({ page }) => {
      // On a phone a row is a tap target, as before: it takes no keyboard focus, because a control
      // must never pass under the add button there (DESIGN.md). The table's rows take Tab.
      test.skip(screen.phone, 'phone rows are tap targets')
      profileId = await openCloud(page, 200)
      await rows(page).first().locator('input[type="checkbox"]').focus()
      let reached = 1
      for (let i = 0; i < 160 && reached <= PAGE + 5; i += 1) {
        await page.keyboard.press('Tab')
        await frames(page, 1)
        reached = await page.evaluate(() => {
          const row = document.activeElement?.closest('[data-test-id="transactions-row"]')
          const text = row
            ?.querySelector('[data-test-id="transactions-cell-description"]')
            ?.textContent?.trim()
          const match = /^Sample entry (\d+)$/.exec(text ?? '')
          return match ? Number(match[1]) : -1
        })
        expect(reached, 'focus left the rows').toBeGreaterThan(0)
      }
      expect(reached).toBeGreaterThan(PAGE)
    })

    test('selecting rows works, and select all takes only the loaded rows', async ({ page }) => {
      profileId = await openCloud(page, 400)
      const count = () =>
        ledger(page).getByTestId('bulk-action-bar').locator('span').first().textContent()

      if (screen.phone) {
        await ledger(page).getByTestId('transactions-filter-toggle').click()
        await page.getByTestId('filter-sheet-select-mode').click()
        await entry(page, 2).click()
        await entry(page, 3).click()
        await expect.poll(count).toContain('2 selected')
        return
      }

      // A tick deep in the list: the bar floats at the foot of the screen, and the rows on screen
      // stay put.
      await scrollToEntry(page, 120)
      const seen = await entryBelow(page, screen.height * 0.35)
      expect(seen).not.toBeNull()
      await ledger(page)
        .getByRole('checkbox', { name: `Select Sample entry ${String(seen!.n)}` })
        .check()
      await expect.poll(count).toContain('1 selected')
      await frames(page)
      expect(await topOf(page, seen!.n)).toBeCloseTo(seen!.top, 0)
      await ledger(page)
        .getByRole('checkbox', { name: `Select Sample entry ${String(seen!.n)}` })
        .uncheck()

      // Select all: what is loaded, not every entry that matches.
      await page.evaluate(() => {
        window.scrollTo(0, 0)
      })
      await page.reload()
      await allTime(page)
      await ledger(page).getByRole('checkbox', { name: 'Select all loaded transactions' }).check()
      await expect.poll(count).toContain(`${String(PAGE)} selected`)

      // A bulk delete takes exactly those 50: the other 350 stay.
      await ledger(page)
        .getByTestId('bulk-action-bar')
        .getByRole('button', { name: 'Delete', exact: true })
        .click()
      await page.getByTestId('confirm-accept').click()
      await expectEntries(page, 350)
      await expect(rows(page).first()).toContainText(`Sample entry ${String(PAGE + 1)}`)
    })

    test('the bulk bar floats at the foot of the screen, clear of the add button', async ({
      page,
    }) => {
      profileId = await openCloud(page, 400)
      const bar = ledger(page).getByTestId('bulk-action-bar')
      const add = page.getByTestId('orbit-add-btn')
      if (screen.phone) {
        await ledger(page).getByTestId('transactions-filter-toggle').click()
        await page.getByTestId('filter-sheet-select-mode').click()
        await entry(page, 2).click()
        await entry(page, 3).click()
      } else {
        await ledger(page)
          .getByRole('checkbox', { name: 'Select Sample entry 2', exact: true })
          .check()
        await ledger(page)
          .getByRole('checkbox', { name: 'Select Sample entry 3', exact: true })
          .check()
      }
      await expect(bar).toContainText('2 selected')
      const atFoot = async () => {
        await expect(bar).toBeInViewport({ ratio: 1 })
        const box = (await bar.boundingBox())!
        // At the foot of the screen, and nowhere on the add button or its ring.
        expect(box.y + box.height).toBeGreaterThan(screen.height * 0.75)
        expect(apart(box, (await add.boundingBox())!, 6)).toBe(true)
        return box
      }
      await atFoot()
      // Far down the list it is still there, and Back to top stands clear of it.
      await scrollToEntry(page, 150)
      const box = await atFoot()
      const back = ledger(page).getByTestId('transactions-back-to-top')
      await expect(back).toBeVisible()
      expect(apart((await back.boundingBox())!, box, 4)).toBe(true)
      // It still acts on what is selected, from where it floats.
      await bar.getByRole('button', { name: 'Delete', exact: true }).click()
      await page.getByTestId('confirm-accept').click()
      await expectEntries(page, 398)
      await expect(bar).toBeHidden()
    })

    test('the phone list takes the keyboard: one stop, then Up and Down, and Enter opens', async ({
      page,
    }) => {
      test.skip(!screen.phone, "the table's rows take Tab, each by its checkbox")
      profileId = await openCloud(page, 200)
      const stop = ledger(page).getByTestId('transactions-list-keys')
      // Tab reaches the one stop at the list's top; no row is a stop of its own.
      await ledger(page).getByTestId('transactions-filter-toggle').focus()
      let reached = false
      for (let i = 0; i < 40 && !reached; i += 1) {
        await page.keyboard.press('Tab')
        expect(await focusedEntry(page), 'Tab stopped on a row').toBe(-1)
        reached = await stop.evaluate((el) => el === document.activeElement)
      }
      expect(reached).toBe(true)
      const box = (await stop.boundingBox())!
      expect(apart(box, (await page.getByTestId('orbit-add-btn').boundingBox())!, 6)).toBe(true)
      // One more Tab leaves the list: none of its rows, nor anything in them, is a stop.
      await page.keyboard.press('Tab')
      expect(await insideList(page), 'Tab went on into the list').toBe(false)
      await page.keyboard.press('Shift+Tab')
      await expect(stop).toBeFocused()

      // Down goes into the rows, Up from the first goes back to the stop.
      await page.keyboard.press('ArrowDown')
      await expect.poll(() => focusedEntry(page)).toBe(1)
      await page.keyboard.press('ArrowUp')
      await expect(stop).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect.poll(() => focusedEntry(page)).toBe(1)

      // Down walks on past the first page, loading as it goes.
      for (let i = 0; i < 200 && (await focusedEntry(page)) < PAGE + 5; i += 1) {
        await page.keyboard.press('ArrowDown')
        await frames(page, 2)
      }
      expect(await focusedEntry(page)).toBe(PAGE + 5)
      await page.keyboard.press('ArrowUp')
      await expect.poll(() => focusedEntry(page)).toBe(PAGE + 4)
      await expect(entry(page, PAGE + 4)).toBeInViewport()

      // Enter opens the row the arrows are on, as a tap does; closing it comes back to the row.
      await page.keyboard.press('Enter')
      const drawer = page.getByTestId('tx-detail-drawer')
      await expect(drawer).toBeVisible()
      await expect(drawer).toContainText(`Sample entry ${String(PAGE + 4)}`)
      await page.keyboard.press('Escape')
      await expect(drawer).toBeHidden()
      await expect.poll(() => focusedEntry(page)).toBe(PAGE + 4)
    })

    test('focus stays with its row through a save, and moves on after a delete', async ({
      page,
    }) => {
      test.skip(!screen.phone, "the phone list's keyboard")
      profileId = await openCloud(page, 200)
      await ledger(page).getByTestId('transactions-list-keys').focus()
      for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowDown')
      await expect.poll(() => focusedEntry(page)).toBe(3)
      const drawer = page.getByTestId('tx-detail-drawer')
      // A save brings the row back changed, as a new element: focus comes back to it, and the
      // arrows go on from it.
      await page.keyboard.press('Enter')
      await expect(drawer).toBeVisible()
      await page.getByTestId('tx-notes').fill('Checked against the receipt')
      await page.getByTestId('tx-save-btn').click()
      await expect(drawer).toBeHidden()
      await expect(busy(page)).toHaveCount(0)
      await frames(page, 3)
      await expect.poll(() => focusedEntry(page)).toBe(3)
      await page.keyboard.press('ArrowDown')
      await expect.poll(() => focusedEntry(page)).toBe(4)
      // A delete takes the row away: focus goes to the row after it, not to the add button.
      await page.keyboard.press('Enter')
      await expect(drawer).toBeVisible()
      await page.getByTestId('tx-drawer-more').click()
      await page.getByTestId('tx-delete-btn').click()
      const confirm = page.getByTestId('confirm-accept')
      await confirm.waitFor({ state: 'visible', timeout: 2000 }).catch(() => undefined)
      if (await confirm.isVisible()) await confirm.click()
      await expect(drawer).toBeHidden()
      await expect.poll(() => focusedEntry(page)).toBe(5)
    })

    test('a step onto the next page waits for it, then lands on its first row', async ({
      page,
    }) => {
      test.skip(!screen.phone, "the phone list's keyboard")
      const pages = await holdNextPages(page)
      profileId = await openCloud(page, 200)
      pages.hold()
      // To the last row of the first page; the next page is asked for and held (no wait for it).
      for (let i = 0; i < 40 && !(await centreOn(page, `Sample entry ${String(PAGE)}`)); i += 1) {
        await page.evaluate(() => {
          window.scrollBy(0, window.innerHeight)
        })
        await frames(page, 2)
      }
      await frames(page, 3)
      await focusRowOf(page, PAGE)
      await expect.poll(() => focusedEntry(page)).toBe(PAGE)
      const before = await page.evaluate(() => window.scrollY)
      // The next page is on its way: the step waits, focus stays, and the screen does not run on.
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowDown')
      await frames(page, 4)
      expect(await focusedEntry(page)).toBe(PAGE)
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(120)
      // The page lands below the screen: the screen stays where it is, and the step is taken.
      pages.release()
      await expect.poll(() => focusedEntry(page)).toBe(PAGE + 1)
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(200)
    })

    test('an old link with a page number opens the list at its top', async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      profileId = await newCloudProfile(page, `Scroll ${caseStamp()}`)
      await seedCloudRows(profileId, 120)
      await page.addInitScript(
        ({ pid }) => {
          localStorage.setItem('currentProfileId', String(pid))
          sessionStorage.removeItem('tc:tab-profile')
          localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
        },
        { pid: profileId }
      )
      await leaveOnboarding(page)
      await login(page)
      await navigateToRoute(page, 'transactions?page=3')
      await expect(ledger(page).getByTestId('transactions-header')).toBeVisible()
      await allTime(page)
      await expect(entry(page, 1)).toBeInViewport()
      expect(errors).toEqual([])
    })
  })
}

for (const sized of [
  { label: 'a landscape phone, 740x360', width: 740, height: 360, pinned: false },
  { label: 'a phone, 390, with the period bar pinned', width: 390, height: 844, pinned: true },
]) {
  test.describe(`Transactions keyboard on ${sized.label}`, () => {
    test.use({ viewport: { width: sized.width, height: sized.height } })
    let profileId: number | undefined
    test.afterEach(async ({ page }) => {
      await removeProfile(page, profileId)
      profileId = undefined
    })

    test('the arrows keep the row they are on in sight, under nothing', async ({ page }) => {
      if (sized.pinned) {
        await page.addInitScript(() => {
          localStorage.setItem('finance-sticky-period-bar', 'true')
        })
      }
      profileId = await openCloud(page, 200)
      const bar = ledger(page).getByTestId('bulk-action-bar')
      if (!sized.pinned) {
        // With rows selected the bulk bar floats at the foot of a short screen.
        await ledger(page).getByTestId('transactions-filter-toggle').click()
        await page.getByTestId('filter-sheet-select-mode').click()
        await entry(page, 1).click()
        await expect(bar).toBeVisible()
      } else {
        // Deep in the list, so the period bar is pinned over it; Up brings rows in from above.
        await scrollToEntry(page, 30)
        await focusRowOf(page, 30)
      }
      if (!sized.pinned) await ledger(page).getByTestId('transactions-list-keys').focus()
      for (let step = 1; step <= 8; step += 1) {
        await page.keyboard.press(sized.pinned ? 'ArrowUp' : 'ArrowDown')
        await expect.poll(() => focusedEntry(page)).not.toBe(-1)
        await frames(page, 2)
        const row = await page.evaluate(() => {
          const box = document.activeElement!.getBoundingClientRect()
          return { top: box.top, bottom: box.bottom }
        })
        const header = (await ledger(page).locator('header').first().boundingBox())!
        const covered = sized.pinned ? header.y + header.height : 44
        expect(row.top, `step ${String(step)}: under the top`).toBeGreaterThanOrEqual(covered - 1)
        const foot = sized.pinned ? sized.height : (await bar.boundingBox())!.y
        expect(row.bottom, `step ${String(step)}: under the foot`).toBeLessThanOrEqual(foot + 1)
      }
    })
  })
}

/** Main-thread time the page has spent on its own scripts, styles and layout so far, in ms. */
async function pageWork(cdp: CDPSession): Promise<number> {
  const { metrics } = await cdp.send('Performance.getMetrics')
  const seconds = ['ScriptDuration', 'RecalcStyleDuration', 'LayoutDuration'].map(
    (name) => metrics.find((metric) => metric.name === name)!.value
  )
  return seconds.reduce((sum, one) => sum + one, 0) * 1000
}

/**
 * Scrolls `step` pixels a frame until entry `until` is on the page, for at most `limit` ms, and
 * measures each frame, the rows on the page and the page's own work.
 */
async function longScroll(page: Page, { step, until, limit }: typeof LONG_SCROLL) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const before = await pageWork(cdp)
  const result = await page.evaluate(
    async ({ px, last: goal, most: longest }) => {
      const gaps: number[] = []
      const longTasks: number[] = []
      const observer = new PerformanceObserver((list) => {
        for (const task of list.getEntries()) longTasks.push(task.duration)
      })
      observer.observe({ type: 'longtask' })
      const startY = window.scrollY
      let mostRows = 0
      let reached = 0
      let last = await new Promise<number>((r) => requestAnimationFrame(r))
      const end = last + longest
      await new Promise<void>((resolve) => {
        const tick = (now: number) => {
          gaps.push(now - last)
          last = now
          window.scrollBy(0, px)
          if (gaps.length % 4 === 0) {
            const shown = document.querySelectorAll(
              '[data-test-id="page-transactions"] [data-test-id="transactions-row"]'
            )
            mostRows = Math.max(mostRows, shown.length)
            const entry = /Sample entry (\d+)/.exec(shown[shown.length - 1]?.textContent ?? '')
            reached = Math.max(reached, Number(entry?.[1] ?? 0))
          }
          if (now < end && reached < goal) requestAnimationFrame(tick)
          else resolve()
        }
        requestAnimationFrame(tick)
      })
      observer.disconnect()
      const sorted = [...gaps].sort((a, b) => a - b)
      const at = (q: number) =>
        Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]! * 10) / 10
      return {
        frames: gaps.length,
        p50: at(0.5),
        p95: at(0.95),
        p99: at(0.99),
        longTasks: longTasks.length,
        longestTask: Math.round(Math.max(0, ...longTasks)),
        mostRows,
        reached,
        scrolled: Math.round(window.scrollY - startY),
        domNodes: document.querySelectorAll('*').length,
      }
    },
    { px: step, last: until, most: limit }
  )
  const work = Math.round(((await pageWork(cdp)) - before) / (result.frames / 10)) / 10
  await cdp.detach()
  return { ...result, work }
}

type ScrollResult = Awaited<ReturnType<typeof longScroll>>

function report(label: string, result: ScrollResult): void {
  test.info().annotations.push({ type: 'long scroll', description: JSON.stringify(result) })
  // The numbers the PR quotes: printed so a run's log carries them.
  console.log(`[long scroll] ${label} ${JSON.stringify(result)}`)
}

/** Ten thousand invented entries in a profile of this browser's own, written into IndexedDB. */
async function seedLocalRows(page: Page, count: number): Promise<void> {
  await page.evaluate(
    (total) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('finance-manager')
        request.onerror = () => {
          reject(request.error ?? new Error('could not open the store'))
        }
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction(['profiles', 'transactions'], 'readwrite')
          const made = tx
            .objectStore('profiles')
            .add({ name: 'Scroll sample', created_at: '2026-01-01T00:00:00.000Z' })
          made.onsuccess = () => {
            const pid = Number(made.result)
            const store = tx.objectStore('transactions')
            const start = Date.UTC(2026, 10, 28)
            for (let n = total; n >= 1; n -= 1) {
              const date = new Date(start - Math.floor((n - 1) / 3) * 86_400_000)
                .toISOString()
                .slice(0, 10)
              store.add({
                profile_id: pid,
                description: `Sample entry ${String(n)}`,
                amount: 4 + (n % 37),
                amount_local: 4 + (n % 37),
                currency: 'EUR',
                exchange_rate: 1,
                date,
                type: n % 10 === 0 ? 'income' : 'expense',
                category_id: null,
                account_id: null,
                transfer_account_id: null,
                reconciled: 0,
                notes: '',
                beneficiary: '',
                payor: '',
                means_of_payment: '',
                created_at: '2026-11-28T08:00:00.000Z',
                updated_at: '2026-11-28T08:00:00.000Z',
              })
            }
            localStorage.setItem('currentProfileId', String(pid))
            sessionStorage.removeItem('tc:tab-profile')
            localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
          }
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onerror = () => {
            reject(tx.error ?? new Error('could not write the entries'))
          }
        }
      }),
    count
  )
}

// Past 650 held rows, so pages far behind are let go while it scrolls.
const LONG_SCROLL = { step: 80, until: 800, limit: 60_000 }

/** The most work a frame may take, in ms. A frame at 60 a second lasts 16.7. */
const FRAME_WORK = 10

/**
 * What a long scroll must show: one request at a time is checked by the caller; here, a bounded
 * DOM, the whole way covered, and little work a frame. The time between frames is reported and not
 * judged: a runner without a graphics card paints at 12 to 60 a second whatever the page does. The
 * work is about 2 ms a frame, 5 with the processor slowed fourfold; building the rows near the
 * screen again each frame takes 23.
 */
async function expectSmooth(page: Page, result: Awaited<ReturnType<typeof longScroll>>) {
  expect(result.mostRows).toBeLessThan(100)
  expect(result.reached).toBeGreaterThanOrEqual(LONG_SCROLL.until)
  expect(result.work).toBeLessThan(FRAME_WORK)
  // Still the list, not the page's error screen.
  await expect(rows(page).first()).toBeVisible()
}

for (const screen of [WIDTHS[1]!, WIDTHS[3]!]) {
  test.describe(`Transactions infinite list, 10,000 entries, ${screen.label}`, () => {
    test.use({ viewport: { width: screen.width, height: screen.height } })
    test.setTimeout(120_000)

    test('scrolls smoothly on the Worker', async ({ page }) => {
      const reads = watchPageReads(page)
      const profileId = await openCloud(page, 10_000)
      try {
        await expectEntries(page, 10_000)
        await expect.poll(() => reads.inFlight).toBe(0)
        reads.restart()
        const result = await longScroll(page, LONG_SCROLL)
        report(`worker ${screen.label}`, result)
        expect(reads.most).toBe(1)
        await expectSmooth(page, result)
      } finally {
        await removeProfile(page, profileId)
      }
    })

    test('scrolls smoothly in local-first mode', async ({ page }) => {
      await leaveOnboarding(page)
      await gotoServerless(page, 'transactions', 'transactions-header')
      await seedLocalRows(page, 10_000)
      await page.reload()
      await expect(ledger(page).getByTestId('transactions-header')).toBeVisible({ timeout: 30_000 })
      await allTime(page)
      await expectEntries(page, 10_000)
      const result = await longScroll(page, LONG_SCROLL)
      report(`local-first ${screen.label}`, result)
      await expectSmooth(page, result)
    })
  })
}

// The bulk bar keeps its count and its buttons on one line on landscape phones wide enough for
// it, "This is a loan payment" included: at 667x375 it wrapped once that button was added, and
// the row the arrows were on went under the bar (the test above). A container query on the bar
// shows that button's icon alone, and sets the buttons closer, where the bar is narrow.
for (const size of [
  { width: 932, height: 430 },
  { width: 740, height: 360 },
  { width: 667, height: 375 },
]) {
  test.describe(`The bulk bar on a ${String(size.width)}x${String(size.height)} landscape phone`, () => {
    test.use({ viewport: size })
    let profileId: number | undefined
    test.afterEach(async ({ page }) => {
      await removeProfile(page, profileId)
      profileId = undefined
    })

    test('keeps its count and buttons on one line, "This is a loan payment" named', async ({
      page,
    }) => {
      profileId = await openCloud(page, 200)
      if (size.width <= 768) {
        await ledger(page).getByTestId('transactions-filter-toggle').click()
        await page.getByTestId('filter-sheet-select-mode').click()
        await entry(page, 1).click()
      } else {
        await ledger(page).getByLabel('Select Sample entry 1', { exact: true }).check()
      }
      const bar = ledger(page).getByTestId('bulk-action-bar')
      const loan = bar.getByTestId('bulk-loan-payment-btn')
      await expect(loan).toBeVisible()
      await expect(loan).toHaveAccessibleName('This is a loan payment')
      const lines = await bar.evaluate((el) => {
        const tops = [...el.children].map((child) => child.getBoundingClientRect())
        const count = tops[0]!
        const actions = tops[1]!
        return { count: count.top + count.height / 2, actions: actions.top + actions.height / 2 }
      })
      // Side by side: their middles are level, where a wrap puts the buttons a line below.
      expect(Math.abs(lines.count - lines.actions)).toBeLessThan(8)
    })
  })
}
