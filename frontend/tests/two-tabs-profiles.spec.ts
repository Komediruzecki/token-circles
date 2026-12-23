/**
 * Two tabs of one browser on two profiles: each reads and writes the profile it shows.
 *
 * The open profile, the household selection and the shown currency are kept in localStorage,
 * which every tab of the browser shares, and every request used to build its headers from there.
 * A switch in tab B so moved tab A's next write to B's profile while A still showed its own, and
 * A's next read filled its page with B's rows under its own profile's name. A tab keeps its own
 * now (core/apiProfileScope.ts, core/shownCurrency.ts), over a reload too: the app reloads itself
 * for an update. localStorage keeps the last choice, for a new tab.
 *
 * Signed in, on an account of the spec's own, and local-first, on the example profiles.
 */
import { expect, test } from '@playwright/test'
import { onboardingDecided } from './onboarding-decided'
import { deleteAccount, signIn, signUpAndIn } from './own-account'
import { E2E_BASE } from './test-helpers'
import type { Browser, BrowserContext, Page, Request } from '@playwright/test'

interface Row {
  id: number
  description: string
  amount: number
  profile_id?: number
}

/** A request through the app's own API client, scoped as the app scopes it. */
async function viaApp<T = unknown>(
  page: Page,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  body?: unknown
): Promise<T> {
  const answer = await page.evaluate(
    async (req) => {
      const spec = '/src/core/api.ts'
      const mod = (await import(/* @vite-ignore */ spec)) as {
        apiGet: (url: string, scope?: string) => Promise<unknown>
        apiPost: (url: string, body: unknown) => Promise<unknown>
        apiPut: (url: string, body: unknown) => Promise<unknown>
        apiDelete: (url: string) => Promise<unknown>
      }
      if (req.method === 'GET') return mod.apiGet(req.url, 'household')
      if (req.method === 'POST') return mod.apiPost(req.url, req.body)
      if (req.method === 'PUT') return mod.apiPut(req.url, req.body)
      return mod.apiDelete(req.url)
    },
    { method, url, body }
  )
  return answer as T
}

/** What the tab reads and writes: the profile its requests name, and the household it reads. */
async function scopeOf(page: Page): Promise<{ active: number; household: number[] }> {
  return page.evaluate(async () => {
    const spec = '/src/core/apiProfileScope.ts'
    const mod = (await import(/* @vite-ignore */ spec)) as {
      activeProfileId: () => number
      householdProfileIds: () => number[]
    }
    return { active: mod.activeProfileId(), household: mod.householdProfileIds() }
  })
}

/** The currency this tab shows amounts in. */
async function shownCurrency(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const spec = '/src/core/shownCurrency.ts'
    const mod = (await import(/* @vite-ignore */ spec)) as { getLocalCurrency: () => string }
    return mod.getLocalCurrency()
  })
}

/** The rows of a transactions list, as either runtime answers it. */
function rowsOf(answer: unknown): Row[] {
  if (Array.isArray(answer)) return answer as Row[]
  const list = answer as { rows?: Row[]; transactions?: Row[] }
  return list.rows ?? list.transactions ?? []
}

/** Today on the page's own calendar. */
async function today(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const spec = '/src/utils/period.ts'
    const mod = (await import(/* @vite-ignore */ spec)) as { localToday: () => string }
    return mod.localToday()
  })
}

const chip = (page: Page) => page.getByTestId('profile-dropdown-btn')

/** Picks `id` as the open profile from the rail's profile menu, as a person does. */
async function switchTo(page: Page, id: number, name: string): Promise<void> {
  await chip(page).click()
  await page.locator(`[data-profile-id="${id}"] button[title="Set as primary profile"]`).click()
  await expect(chip(page)).toHaveAccessibleName(new RegExp(name), { timeout: 15_000 })
}

/** The rows of the transactions page, by description. */
function listed(page: Page, description: string) {
  return page.getByTestId('transactions-row').filter({ hasText: description })
}

/** Goes to `route` inside the open page, without a reload, the way the rail does. */
async function goTo(page: Page, route: string): Promise<void> {
  await page.evaluate((hash) => {
    window.location.hash = hash
  }, route)
}

/** Every profile header the page sends from now on, for /api/ requests that carry one. */
function recordProfileHeaders(page: Page): Array<{ url: string; id: string; ids?: string }> {
  const seen: Array<{ url: string; id: string; ids?: string }> = []
  page.on('request', (request: Request) => {
    if (!request.url().includes('/api/')) return
    const headers = request.headers()
    const id = headers['x-profile-id']
    if (id === undefined) return
    seen.push({ url: request.url(), id, ids: headers['x-profile-ids'] })
  })
  return seen
}

/** Delete the account at `email`, signing in to it first if the session is another's now. */
async function signInAgainAndDelete(ctx: BrowserContext, email: string): Promise<void> {
  await signIn(ctx, email).catch(() => undefined)
  await deleteAccount(ctx, email)
}

/**
 * Tab A shows `mine`, tab B switches to `theirs` and closes, and A reads its profile list again
 * after a rename there: a repair, no choice. A new tab opens B's choice whole, `theirs` alone. Then
 * A ticks both profiles in its household, a choice: the next new tab opens A's pair whole.
 */
async function lastChoiceStaysWhole(
  ctx: BrowserContext,
  mine: { id: number; name: string },
  theirs: { id: number; name: string }
): Promise<void> {
  const tabA = await ctx.newPage()
  await tabA.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
  await expect(chip(tabA)).toHaveAccessibleName(new RegExp(mine.name), { timeout: 45_000 })
  const tabB = await ctx.newPage()
  await tabB.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
  await expect(chip(tabB)).toHaveAccessibleName(new RegExp(mine.name), { timeout: 45_000 })
  await switchTo(tabB, theirs.id, theirs.name)
  await tabB.close()

  // A renames its profile, and reads its own list again.
  await viaApp(tabA, 'PUT', `/api/profiles/${mine.id}`, { name: `${mine.name} Renamed` })
  await expect
    .poll(
      () =>
        tabA.evaluate(async () => {
          const spec = '/src/core/appStore.ts'
          const mod = (await import(/* @vite-ignore */ spec)) as {
            getProfiles: () => Array<{ name: string }>
          }
          return mod.getProfiles().map((profile) => profile.name)
        }),
      { timeout: 15_000 }
    )
    .toContain(`${mine.name} Renamed`)
  expect(await scopeOf(tabA)).toEqual({ active: mine.id, household: [mine.id] })

  // B's choice, whole: a reload of B or a new tab reads `theirs` alone.
  const tabC = await ctx.newPage()
  await tabC.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
  await expect(chip(tabC)).toHaveAccessibleName(new RegExp(theirs.name), { timeout: 45_000 })
  expect(await scopeOf(tabC)).toEqual({ active: theirs.id, household: [theirs.id] })
  await tabC.close()

  // A ticks both, as Settings > Household does: a choice, A's pair.
  await tabA.evaluate(
    async (ids) => {
      const spec = '/src/core/apiProfileScope.ts'
      const mod = (await import(/* @vite-ignore */ spec)) as {
        setProfileSelection: (ids: number[]) => void
      }
      mod.setProfileSelection(ids)
    },
    [mine.id, theirs.id]
  )
  const tabD = await ctx.newPage()
  await tabD.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
  await expect(chip(tabD)).toBeVisible({ timeout: 45_000 })
  await expect
    .poll(() => scopeOf(tabD), { timeout: 15_000 })
    .toEqual({ active: mine.id, household: [mine.id, theirs.id] })
}

async function freshContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: E2E_BASE, storageState: { cookies: [], origins: [] } })
}

/**
 * The new account's own profile, renamed Pine Sample, and Birch Sample beside it: the free plan's
 * two.
 */
async function twoProfiles(ctx: BrowserContext): Promise<{ pine: number; birch: number }> {
  const listed = await ctx.request.get('/api/profiles')
  expect(listed.ok(), await listed.text()).toBeTruthy()
  const pine = ((await listed.json()) as Array<{ id: number }>)[0]!.id
  const renamed = await ctx.request.put(`/api/profiles/${pine}`, { data: { name: 'Pine Sample' } })
  expect(renamed.ok(), await renamed.text()).toBeTruthy()
  const made = await ctx.request.post('/api/profiles', { data: { name: 'Birch Sample' } })
  expect(made.ok(), await made.text()).toBeTruthy()
  return { pine, birch: ((await made.json()) as { id: number }).id }
}

test.describe('two tabs on two profiles, signed in', () => {
  // One after another: each signs up an account of its own, and four at once on one local Worker
  // could answer a sign-in with a 500.
  test.describe.configure({ mode: 'default' })

  test('a switch in tab B leaves tab A reading and writing its own profile, in its own currency', async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    const ctx = await freshContext(browser)
    const account = await signUpAndIn(ctx)
    try {
      const { pine, birch } = await twoProfiles(ctx)
      const setCurrency = async (id: number, currency: string) => {
        const res = await ctx.request.put('/api/settings', {
          headers: { 'X-Profile-Id': String(id) },
          data: { currency },
        })
        expect(res.ok(), await res.text()).toBeTruthy()
      }
      await setCurrency(pine, 'EUR')
      await setCurrency(birch, 'HUF')

      const flags = onboardingDecided([account.id])
      await ctx.addInitScript(
        ({ id, flags }) => {
          // Once per browser: a reload keeps the choice the tabs made.
          if (localStorage.getItem('tc-spec-started') === null) {
            localStorage.setItem('tc-spec-started', '1')
            localStorage.setItem('finance_storage_mode', 'self-hosted')
            localStorage.setItem('darkMode', 'false')
            localStorage.setItem('currentProfileId', String(id))
            localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
            localStorage.setItem('localCurrency', 'EUR')
            for (const [key, value] of flags) localStorage.setItem(key, value)
          }
        },
        { id: pine, flags }
      )

      const tabA = await ctx.newPage()
      await tabA.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
      await expect(chip(tabA)).toHaveAccessibleName(/Pine Sample/, { timeout: 20_000 })
      const day = await today(tabA)
      await viaApp(tabA, 'POST', '/api/transactions', {
        description: 'Pine sample kettle',
        amount: 12,
        type: 'expense',
        date: day,
      })

      const tabB = await ctx.newPage()
      await tabB.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
      await expect(chip(tabB)).toHaveAccessibleName(/Pine Sample/, { timeout: 20_000 })
      await switchTo(tabB, birch, 'Birch Sample')
      await expect.poll(() => shownCurrency(tabB)).toBe('HUF')
      await viaApp(tabB, 'POST', '/api/transactions', {
        description: 'Birch sample lamp',
        amount: 30,
        type: 'expense',
        date: day,
      })

      // Tab A still shows Pine, and that is what it reads and writes.
      const sent = recordProfileHeaders(tabA)
      await expect(chip(tabA)).toHaveAccessibleName(/Pine Sample/)
      expect(await scopeOf(tabA)).toEqual({ active: pine, household: [pine] })
      expect(await shownCurrency(tabA)).toBe('EUR')

      // An entry added in A lands in Pine.
      const bread = await viaApp<Row>(tabA, 'POST', '/api/transactions', {
        description: 'Pine sample bread',
        amount: 4,
        type: 'expense',
        date: day,
      })
      // An entry edited in A stays in Pine.
      const pineRows = async () => {
        const res = await ctx.request.get('/api/transactions?limit=50', {
          headers: { 'X-Profile-Id': String(pine) },
        })
        return (await res.json()) as { transactions?: Row[] } | Row[] as unknown
      }
      const kettle = rowsOf(await pineRows()).find(
        (row) => row.description === 'Pine sample kettle'
      )
      expect(kettle).toBeTruthy()
      await viaApp(tabA, 'PUT', `/api/transactions/${kettle!.id}`, {
        description: 'Pine sample kettle',
        amount: 13,
        type: 'expense',
        date: day,
      })
      const inPine = rowsOf(await pineRows())
      expect(inPine.map((row) => row.description).sort()).toEqual(
        ['Pine sample bread', 'Pine sample kettle'].sort()
      )
      expect(Number(inPine.find((row) => row.id === kettle!.id)?.amount)).toBe(13)
      expect(inPine.some((row) => row.id === bread.id)).toBe(true)

      // A list read again in A is Pine's.
      await goTo(tabA, '#bills')
      await expect(tabA.getByTestId('bills-header')).toBeVisible({ timeout: 15_000 })
      await goTo(tabA, '#transactions')
      await expect(listed(tabA, 'Pine sample bread')).toBeVisible({ timeout: 15_000 })
      await expect(listed(tabA, 'Birch sample lamp')).toHaveCount(0)
      // In euros, Pine's currency, not in Birch's forints.
      await expect(listed(tabA, 'Pine sample bread')).toContainText('€')

      // Analytics, opened in A, reads Pine.
      const analytics = tabA.waitForRequest((request) => request.url().includes('/api/analytics'))
      await goTo(tabA, '#analytics')
      const read = await analytics
      expect(read.headers()['x-profile-id']).toBe(String(pine))

      // Every request A sent since B switched named Pine, and only Pine.
      expect(sent.length).toBeGreaterThan(0)
      for (const request of sent) {
        expect(request.id, request.url).toBe(String(pine))
        if (request.ids !== undefined) expect(JSON.parse(request.ids), request.url).toEqual([pine])
      }

      // Tab B is still on Birch and in forints.
      expect(await scopeOf(tabB)).toEqual({ active: birch, household: [birch] })
      expect(await shownCurrency(tabB)).toBe('HUF')

      // A reload of A stays on Pine, as an update's own reload does.
      await tabA.reload({ waitUntil: 'domcontentloaded' })
      await expect(chip(tabA)).toHaveAccessibleName(/Pine Sample/, { timeout: 20_000 })
      expect(await scopeOf(tabA)).toEqual({ active: pine, household: [pine] })
      expect(await shownCurrency(tabA)).toBe('EUR')
      // The last choice is still B's: a new tab opens it, shown and used alike.
      const tabC = await ctx.newPage()
      await tabC.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
      await expect(chip(tabC)).toHaveAccessibleName(/Birch Sample/, { timeout: 20_000 })
      expect(await scopeOf(tabC)).toEqual({ active: birch, household: [birch] })
      await expect.poll(() => shownCurrency(tabC)).toBe('HUF')
    } finally {
      await deleteAccount(ctx, account.email)
      await ctx.close()
    }
  })

  test("a list read again in tab A leaves tab B's last choice whole: B's reload and a new tab read B's profile alone", async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    const ctx = await freshContext(browser)
    const account = await signUpAndIn(ctx)
    try {
      const { pine, birch } = await twoProfiles(ctx)
      const flags = onboardingDecided([account.id])
      await ctx.addInitScript(
        ({ id, flags }) => {
          if (localStorage.getItem('tc-spec-started') === null) {
            localStorage.setItem('tc-spec-started', '1')
            localStorage.setItem('finance_storage_mode', 'self-hosted')
            localStorage.setItem('darkMode', 'false')
            localStorage.setItem('currentProfileId', String(id))
            localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
            for (const [key, value] of flags) localStorage.setItem(key, value)
          }
        },
        { id: pine, flags }
      )
      await lastChoiceStaysWhole(
        ctx,
        { id: pine, name: 'Pine Sample' },
        { id: birch, name: 'Birch Sample' }
      )
    } finally {
      await deleteAccount(ctx, account.email)
      await ctx.close()
    }
  })

  test('a base currency changed in tab B for the profile open in tab A reaches A', async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    const ctx = await freshContext(browser)
    const account = await signUpAndIn(ctx)
    try {
      const { pine } = await twoProfiles(ctx)
      await ctx.request.put('/api/settings', {
        headers: { 'X-Profile-Id': String(pine) },
        data: { currency: 'EUR' },
      })
      const flags = onboardingDecided([account.id])
      await ctx.addInitScript(
        ({ id, flags }) => {
          if (localStorage.getItem('tc-spec-started') === null) {
            localStorage.setItem('tc-spec-started', '1')
            localStorage.setItem('finance_storage_mode', 'self-hosted')
            localStorage.setItem('darkMode', 'false')
            localStorage.setItem('currentProfileId', String(id))
            localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
            for (const [key, value] of flags) localStorage.setItem(key, value)
          }
        },
        { id: pine, flags }
      )
      const tabA = await ctx.newPage()
      await tabA.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
      await expect(chip(tabA)).toHaveAccessibleName(/Pine Sample/, { timeout: 20_000 })
      await expect.poll(() => shownCurrency(tabA)).toBe('EUR')

      const tabB = await ctx.newPage()
      await tabB.goto(`${E2E_BASE}/#settings`, { waitUntil: 'domcontentloaded' })
      await expect(chip(tabB)).toHaveAccessibleName(/Pine Sample/, { timeout: 20_000 })
      // Saved as Settings saves it.
      await viaApp(tabB, 'PUT', '/api/settings', { currency: 'USD' })

      await expect.poll(() => shownCurrency(tabA), { timeout: 15_000 }).toBe('USD')
    } finally {
      await deleteAccount(ctx, account.email)
      await ctx.close()
    }
  })

  test('the profile open in tab A, deleted in tab B: A moves to one that exists and writes there', async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    const ctx = await freshContext(browser)
    const account = await signUpAndIn(ctx)
    try {
      const { pine, birch } = await twoProfiles(ctx)
      const flags = onboardingDecided([account.id])
      await ctx.addInitScript(
        ({ id, flags }) => {
          if (localStorage.getItem('tc-spec-started') === null) {
            localStorage.setItem('tc-spec-started', '1')
            localStorage.setItem('finance_storage_mode', 'self-hosted')
            localStorage.setItem('darkMode', 'false')
            localStorage.setItem('currentProfileId', String(id))
            localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
            for (const [key, value] of flags) localStorage.setItem(key, value)
          }
        },
        { id: pine, flags }
      )
      const tabA = await ctx.newPage()
      await tabA.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
      await expect(chip(tabA)).toHaveAccessibleName(/Pine Sample/, { timeout: 20_000 })

      const tabB = await ctx.newPage()
      await tabB.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
      await switchTo(tabB, birch, 'Birch Sample')
      await viaApp(tabB, 'DELETE', `/api/profiles/${pine}`)

      // A hears of it and opens a profile that exists; the header names it.
      await expect(chip(tabA)).not.toHaveAccessibleName(/Pine Sample/, { timeout: 15_000 })
      const { active } = await scopeOf(tabA)
      expect(active).not.toBe(pine)
      const left = (await (await ctx.request.get('/api/profiles')).json()) as Array<{
        id: number
        name: string
      }>
      const opened = left.find((profile) => profile.id === active)
      expect(opened).toBeTruthy()
      await expect(chip(tabA)).toHaveAccessibleName(new RegExp(opened!.name))
      const day = await today(tabA)
      const saved = await viaApp<Row>(tabA, 'POST', '/api/transactions', {
        description: 'Moved sample cup',
        amount: 3,
        type: 'expense',
        date: day,
      })
      expect(saved.profile_id ?? active).toBe(active)
    } finally {
      await deleteAccount(ctx, account.email)
      await ctx.close()
    }
  })
})

test.describe('two tabs of one account, signed out in one', () => {
  test.describe.configure({ mode: 'default' })

  test('a sign-out in tab B leaves tab A with no profile of the account, and another account signs in clean', async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    const ctx = await freshContext(browser)
    const account = await signUpAndIn(ctx)
    let other: { email: string; id: number } | null = null
    try {
      const { pine, birch } = await twoProfiles(ctx)
      const flags = onboardingDecided([account.id])
      await ctx.addInitScript(
        ({ id, flags }) => {
          if (localStorage.getItem('tc-spec-started') === null) {
            localStorage.setItem('tc-spec-started', '1')
            localStorage.setItem('finance_storage_mode', 'self-hosted')
            localStorage.setItem('darkMode', 'false')
            localStorage.setItem('currentProfileId', String(id))
            localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
            for (const [key, value] of flags) localStorage.setItem(key, value)
          }
        },
        { id: pine, flags }
      )
      const tabA = await ctx.newPage()
      await tabA.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
      await expect(chip(tabA)).toHaveAccessibleName(/Pine Sample/, { timeout: 20_000 })
      const tabB = await ctx.newPage()
      await tabB.goto(`${E2E_BASE}/#transactions`, { waitUntil: 'domcontentloaded' })
      await expect(chip(tabB)).toHaveAccessibleName(/Pine Sample/, { timeout: 20_000 })
      await switchTo(tabB, birch, 'Birch Sample')

      // B signs out, as Settings, Account, Sign out asks.
      await tabB.evaluate(() => window.dispatchEvent(new Event('tc:sign-out-request')))
      await expect(tabB.getByTestId('sign-in-screen')).toBeVisible({ timeout: 20_000 })

      // A hears of it: the sign-in screen, and no profile of the account kept.
      await expect(tabA.getByTestId('sign-in-screen')).toBeVisible({ timeout: 20_000 })
      const kept = await tabA.evaluate(async () => {
        const spec = '/src/core/apiProfileScope.ts'
        const mod = (await import(/* @vite-ignore */ spec)) as {
          profileOpenedHere: () => boolean
          storedProfileId: () => number | null
        }
        return { opened: mod.profileOpenedHere(), stored: mod.storedProfileId() }
      })
      expect(kept).toEqual({ opened: false, stored: null })

      // Another account signs in in B: A's next read names none of the first account's profiles.
      other = await signUpAndIn(ctx)
      await tabA.evaluate(
        (flags) => {
          for (const [key, value] of flags) localStorage.setItem(key, value)
        },
        onboardingDecided([other.id])
      )
      const sent = recordProfileHeaders(tabA)
      await tabA.reload({ waitUntil: 'domcontentloaded' })
      await expect(chip(tabA)).toBeVisible({ timeout: 20_000 })
      const theirs = (await (await ctx.request.get('/api/profiles')).json()) as Array<{
        id: number
      }>
      expect(sent.some((request) => request.id === String(theirs[0]!.id))).toBe(true)
      // Before the list is in, a request names the default; never a profile of the account before.
      for (const request of sent) {
        expect([String(pine), String(birch)], request.url).not.toContain(request.id)
      }
    } finally {
      if (other) await deleteAccount(ctx, other.email)
      await signInAgainAndDelete(ctx, account.email)
      await ctx.close()
    }
  })
})

test.describe('two tabs on two profiles, local-first', () => {
  async function openLocal(page: Page, route = 'transactions'): Promise<void> {
    await page.goto(`${E2E_BASE}/#${route}`, { waitUntil: 'domcontentloaded' })
    await expect(chip(page)).toBeVisible({ timeout: 45_000 })
  }

  async function localContext(browser: Browser): Promise<BrowserContext> {
    const ctx = await freshContext(browser)
    const flags = onboardingDecided(['local'])
    await ctx.addInitScript((flags) => {
      if (localStorage.getItem('tc-spec-started') === null) {
        localStorage.setItem('tc-spec-started', '1')
        localStorage.setItem('finance_storage_mode', 'serverless')
        localStorage.setItem('darkMode', 'false')
        for (const [key, value] of flags) localStorage.setItem(key, value)
      }
    }, flags)
    return ctx
  }

  /** The row `id` as IndexedDB holds it. */
  async function storedRow(page: Page, id: number): Promise<Row | undefined> {
    return page.evaluate(
      (rowId) =>
        new Promise<Row | undefined>((resolve, reject) => {
          const open = indexedDB.open('finance-manager')
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const db = open.result
            try {
              const get = db.transaction('transactions').objectStore('transactions').get(rowId)
              get.onsuccess = () => {
                db.close()
                resolve(get.result as Row | undefined)
              }
              get.onerror = () => reject(get.error)
            } catch (error) {
              db.close()
              reject(error)
            }
          }
        }),
      id
    )
  }

  test('a switch in tab B leaves tab A reading and writing its own profile', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const ctx = await localContext(browser)
    try {
      const tabA = await ctx.newPage()
      await openLocal(tabA)
      const profiles = await viaApp<Array<{ id: number; name: string }>>(
        tabA,
        'GET',
        '/api/profiles?counts=0'
      )
      expect(profiles.length).toBeGreaterThanOrEqual(2)
      const { active } = await scopeOf(tabA)
      const mine = profiles.find((profile) => profile.id === active)!
      const theirs = profiles.find((profile) => profile.id !== active)!
      expect(mine).toBeTruthy()
      const day = await today(tabA)

      const tabB = await ctx.newPage()
      await openLocal(tabB)
      await switchTo(tabB, theirs.id, theirs.name)
      const lamp = await viaApp<Row>(tabB, 'POST', '/api/transactions', {
        description: 'Birch sample lamp',
        amount: 30,
        type: 'expense',
        date: day,
      })
      expect((await storedRow(tabB, lamp.id))?.profile_id).toBe(theirs.id)

      await expect(chip(tabA)).toHaveAccessibleName(new RegExp(mine.name))
      expect(await scopeOf(tabA)).toEqual({ active: mine.id, household: [mine.id] })

      // Added in A: Pine's.
      const bread = await viaApp<Row>(tabA, 'POST', '/api/transactions', {
        description: 'Pine sample bread',
        amount: 4,
        type: 'expense',
        date: day,
      })
      expect((await storedRow(tabA, bread.id))?.profile_id).toBe(mine.id)
      // Edited in A: still A's.
      await viaApp(tabA, 'PUT', `/api/transactions/${bread.id}`, {
        description: 'Pine sample bread',
        amount: 5,
        type: 'expense',
        date: day,
      })
      const edited = await storedRow(tabA, bread.id)
      expect(edited?.profile_id).toBe(mine.id)
      expect(Number(edited?.amount)).toBe(5)

      // A list read again in A is A's profile's.
      await goTo(tabA, '#bills')
      await expect(tabA.getByTestId('bills-header')).toBeVisible({ timeout: 15_000 })
      await goTo(tabA, '#transactions')
      await expect(listed(tabA, 'Pine sample bread')).toBeVisible({ timeout: 15_000 })
      await expect(listed(tabA, 'Birch sample lamp')).toHaveCount(0)
      const rows = rowsOf(await viaApp(tabA, 'GET', '/api/transactions?limit=500'))
      expect(rows.some((row) => row.id === bread.id)).toBe(true)
      expect(rows.some((row) => row.id === lamp.id)).toBe(false)

      // Analytics opens in A on A's profile.
      await goTo(tabA, '#analytics')
      await expect(tabA.getByTestId('analytics-header')).toBeVisible({ timeout: 20_000 })
      expect(await scopeOf(tabA)).toEqual({ active: mine.id, household: [mine.id] })
      await expect(chip(tabA)).toHaveAccessibleName(new RegExp(mine.name))

      // A reload of A stays on its profile; a new tab opens B's, the last choice.
      await tabA.reload({ waitUntil: 'domcontentloaded' })
      await expect(chip(tabA)).toHaveAccessibleName(new RegExp(mine.name), { timeout: 30_000 })
      expect(await scopeOf(tabA)).toEqual({ active: mine.id, household: [mine.id] })
      const tabC = await ctx.newPage()
      await openLocal(tabC)
      await expect(chip(tabC)).toHaveAccessibleName(new RegExp(theirs.name), { timeout: 30_000 })
      expect(await scopeOf(tabC)).toEqual({ active: theirs.id, household: [theirs.id] })
    } finally {
      await ctx.close()
    }
  })

  test('tab B leaves the example data for an account: tab A starts again there as well', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const ctx = await localContext(browser)
    try {
      const tabA = await ctx.newPage()
      await openLocal(tabA)
      const tabB = await ctx.newPage()
      await openLocal(tabB)
      await tabB.evaluate(async () => {
        const spec = '/src/core/demoMode.ts'
        const mod = (await import(/* @vite-ignore */ spec)) as {
          leaveExamplesForAccount: () => void
        }
        mod.leaveExamplesForAccount()
      })
      await expect(tabB.getByTestId('sign-in-screen')).toBeVisible({ timeout: 45_000 })
      // The person comes back to A: Playwright gives no page the focus of its own accord.
      await tabA.evaluate(() => {
        window.dispatchEvent(new Event('focus'))
      })
      await expect(tabA.getByTestId('sign-in-screen')).toBeVisible({ timeout: 45_000 })
    } finally {
      await ctx.close()
    }
  })

  test("a list read again in tab A leaves tab B's last choice whole: B's reload and a new tab read B's profile alone", async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const ctx = await localContext(browser)
    try {
      const first = await ctx.newPage()
      await openLocal(first)
      const profiles = await viaApp<Array<{ id: number; name: string }>>(
        first,
        'GET',
        '/api/profiles?counts=0'
      )
      const { active } = await scopeOf(first)
      const mine = profiles.find((profile) => profile.id === active)!
      const theirs = profiles.find((profile) => profile.id !== active)!
      await first.close()
      await lastChoiceStaysWhole(ctx, mine, theirs)
    } finally {
      await ctx.close()
    }
  })

  test('the profile open in tab A, deleted in tab B: A moves to one that exists and writes there', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const ctx = await localContext(browser)
    try {
      const tabA = await ctx.newPage()
      await openLocal(tabA)
      const profiles = await viaApp<Array<{ id: number; name: string }>>(
        tabA,
        'GET',
        '/api/profiles?counts=0'
      )
      const { active: before } = await scopeOf(tabA)
      const mine = profiles.find((profile) => profile.id === before)!
      const theirs = profiles.find((profile) => profile.id !== before)!

      const tabB = await ctx.newPage()
      await openLocal(tabB)
      await switchTo(tabB, theirs.id, theirs.name)
      await viaApp(tabB, 'DELETE', `/api/profiles/${mine.id}`)

      await expect(chip(tabA)).not.toHaveAccessibleName(new RegExp(mine.name), {
        timeout: 15_000,
      })
      const { active } = await scopeOf(tabA)
      expect(active).not.toBe(mine.id)
      const left = await viaApp<Array<{ id: number; name: string }>>(
        tabA,
        'GET',
        '/api/profiles?counts=0'
      )
      const opened = left.find((profile) => profile.id === active)
      expect(opened).toBeTruthy()
      await expect(chip(tabA)).toHaveAccessibleName(new RegExp(opened!.name))
      const day = await today(tabA)
      const cup = await viaApp<Row>(tabA, 'POST', '/api/transactions', {
        description: 'Moved sample cup',
        amount: 3,
        type: 'expense',
        date: day,
      })
      expect((await storedRow(tabA, cup.id))?.profile_id).toBe(active)
    } finally {
      await ctx.close()
    }
  })
})
