/**
 * A browser that holds local-first data from an older build loads the candidate. Every row the old
 * build wrote must still be there with the same values, the app must work on it, and the hard cases
 * must hold: an old tab still open while the new one upgrades, an upgrade cut short, a tab killed in
 * the middle of it, and the old build opened once more on the upgraded data.
 *
 * Two jumps, each with its own build folder: `v5176` (v5.17.6, IndexedDB v13), the last build before
 * v6, which somebody may still come back from; and `previous`, the release before the candidate,
 * which is the jump everybody makes. Needs production builds, as s15 does:
 *
 *   RELEASE_BUILDS_DIR=<dir> pnpm run test:e2e:release tests/release/s18-v6-local-upgrade.spec.ts
 *
 * where <dir>/v5176 is `vite build` of tag v5.17.6, <dir>/previous of the last release and <dir>/rc
 * of the candidate, all with VITE_API_URL pointing at a dead local port. A jump whose folder is
 * missing is skipped, and so are the upgrade cases of a `previous` on the candidate's own database
 * version. Each tab is served from its own folder by Playwright routing on a made-up origin, every
 * other request is aborted and service workers are blocked (see s15-two-tab-upgrade.spec.ts for why
 * the routing is per tab).
 *
 * The data is written by the old build itself: its local API router is a chunk of its own
 * (assets/localApiRouter-*.js) whose `routeApiRequest` export keeps its name, and importing that
 * chunk's URL in the page hands back the instance the app loaded. So every row below went through
 * the old build's handlers, checks and IndexedDB code, exactly as the app's own pages would write it.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from
   RELEASE_BUILDS_DIR, the tester's own builds */
import { expect, test } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { choose, setAmount } from '../line-form'
import { openFullTransactionForm } from '../test-helpers'
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test'

const BUILDS = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  ?.env?.RELEASE_BUILDS_DIR
const ORIGIN = 'http://127.0.0.1:3837'
const NEW = 'rc'
const PROFILE = 'Zz Upgrade'

/** The database version a build opens, from its version.json; v5.17.6 names none and opens 13. */
function databaseVersionOf(build: string): number {
  const file = join(BUILDS ?? '', build, 'version.json')
  if (!BUILDS || !existsSync(file)) return 0
  return (JSON.parse(readFileSync(file, 'utf8')) as { dbVersion?: number }).dbVersion ?? 13
}

const has = (build: string) => databaseVersionOf(build) > 0
const TO = databaseVersionOf(NEW)

// ---------------------------------------------------------------------------------------------
// Serving builds
// ---------------------------------------------------------------------------------------------

async function offlineContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  await context.route('**/*', (route) => route.abort())
  return context
}

async function serve(page: Page, root: () => string): Promise<void> {
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ORIGIN) return route.abort()
    let file = join(root(), decodeURIComponent(url.pathname))
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root(), 'index.html')
    return route.fulfill({ path: file, headers: { 'Cache-Control': 'no-store' } })
  })
}

async function tabOn(context: BrowserContext, build: string): Promise<Page> {
  const page = await context.newPage()
  await serve(page, () => join(BUILDS as string, build))
  return page
}

/** The URL of a build's local API router chunk. */
function routerChunk(build: string): string {
  const name = readdirSync(join(BUILDS as string, build, 'assets')).find((f) =>
    /^localApiRouter-.*\.js$/.test(f)
  )
  if (!name) throw new Error(`no localApiRouter chunk in ${build}`)
  return `/assets/${name}`
}

function watchConsole(page: Page): string[] {
  const seen: string[] = []
  page.on('console', (m) => {
    if (/VersionError|Validation failed|stopped before it finished/.test(m.text())) {
      seen.push(m.text())
    }
  })
  page.on('pageerror', (e) => seen.push(`pageerror: ${e.message}`))
  return seen
}

// ---------------------------------------------------------------------------------------------
// The database, read below the app
// ---------------------------------------------------------------------------------------------

type Row = Record<string, unknown>
interface Dump {
  version: number
  stores: Record<string, Row[]>
  indexes: Record<string, string[]>
}

/**
 * Every store's rows, its indexes and the version, read on a short-lived connection that asks for
 * no version. Binary values (a receipt's file) come back as `{ __bytes: <base64> }`.
 */
async function dump(page: Page): Promise<Dump> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      // eslint-disable-next-line no-restricted-globals -- reading the stores is the point
      const req = indexedDB.open('finance-manager')
      req.onsuccess = () => {
        resolve(req.result)
      }
      req.onerror = () => {
        reject(new Error(String(req.error)))
      }
    })
    const names = [...db.objectStoreNames]
    const stores: Record<string, unknown[]> = {}
    const indexes: Record<string, string[]> = {}
    const tx = db.transaction(names, 'readonly')
    await Promise.all(
      names.map(
        (name) =>
          new Promise<void>((resolve, reject) => {
            const store = tx.objectStore(name)
            indexes[name] = [...store.indexNames].sort()
            const req = store.getAll()
            req.onsuccess = () => {
              stores[name] = req.result as unknown[]
              resolve()
            }
            req.onerror = () => {
              reject(new Error(String(req.error)))
            }
          })
      )
    )
    const version = db.version
    db.close()
    const b64 = (bytes: Uint8Array) => {
      let s = ''
      for (const b of bytes) s += String.fromCharCode(b)
      return btoa(s)
    }
    const plain = async (v: unknown): Promise<unknown> => {
      if (v instanceof ArrayBuffer) return { __bytes: b64(new Uint8Array(v)) }
      if (ArrayBuffer.isView(v)) {
        return { __bytes: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) }
      }
      if (v instanceof Blob) return { __bytes: b64(new Uint8Array(await v.arrayBuffer())) }
      if (Array.isArray(v)) return Promise.all(v.map(plain))
      if (v && typeof v === 'object') {
        const out: Record<string, unknown> = {}
        for (const [k, x] of Object.entries(v)) out[k] = await plain(x)
        return out
      }
      return v
    }
    return {
      version,
      stores: (await plain(stores)) as Record<string, Record<string, unknown>[]>,
      indexes,
    }
  })
}

const counts = (d: Dump) =>
  Object.fromEntries(Object.entries(d.stores).map(([name, rows]) => [name, rows.length]))

/** The key of a row in a store: its id, or the settings key, or the tombstone's compound key. */
function keyOf(store: string, row: Row): string {
  if (store === 'settings') return String(row.key)
  if ('id' in row) return String(row.id)
  return JSON.stringify(row)
}

/** Fields an upgrade may change on a row that already existed, by store, and why. */
type Changes = Record<string, Record<string, string>>

/** From v13 (5.17.6). Anything else that differs between the old row and the new one is a failure. */
const CHANGES_FROM_13: Changes = {
  // v17 (worker 0048): drift settings with their defaults, and an account with no anchor whose
  // stored balance had drifted from its rows has its starting balance take up the difference.
  accounts: {
    drift_tolerance: 'v17 adds it as null',
    drift_check: 'v17 adds the default for the account type',
    starting_balance: 'v17 moves drift into it for an account with no opening anchor',
  },
  // v21 (worker 0054): a bill's payment fields are cleared once its payments are rows.
  bills: {
    payment_transaction_id: 'v21 clears it',
    payment_wrote_transaction: 'v21 clears it',
    payment_previous_paid_date: 'v21 clears it',
  },
}

interface RowDiff {
  store: string
  key: string
  field: string
  before: unknown
  after: unknown
}

/**
 * Each row of `before` against the row with its key in `after`: a missing row, and every field
 * whose value changed or went, except those `changes` allows. A field the upgrade added is
 * reported only when it is not one `changes` names.
 */
function compareRows(
  before: Dump,
  after: Dump,
  changes: Changes,
  skip: (store: string, row: Row) => boolean = () => false
): { missing: string[]; changed: RowDiff[]; allowed: RowDiff[] } {
  const missing: string[] = []
  const changed: RowDiff[] = []
  const allowed: RowDiff[] = []
  for (const [store, rows] of Object.entries(before.stores)) {
    const now = new Map((after.stores[store] ?? []).map((r) => [keyOf(store, r), r]))
    for (const row of rows) {
      if (skip(store, row)) continue
      const key = keyOf(store, row)
      const later = now.get(key)
      if (!later) {
        missing.push(`${store} ${key}`)
        continue
      }
      for (const field of new Set([...Object.keys(row), ...Object.keys(later)])) {
        const a = JSON.stringify(row[field])
        const b = JSON.stringify(later[field])
        if (a === b) continue
        const diff = { store, key, field, before: row[field], after: later[field] }
        if (changes[store]?.[field]) allowed.push(diff)
        else changed.push(diff)
      }
    }
  }
  return { missing, changed, allowed }
}

// ---------------------------------------------------------------------------------------------
// The app's own API, called in the page through a build's router chunk
// ---------------------------------------------------------------------------------------------

interface Reply {
  status: number
  body: any
}

async function callRouter(
  page: Page,
  chunk: string,
  profileId: number | null,
  method: string,
  path: string,
  body?: unknown
): Promise<Reply> {
  return page.evaluate(
    async ([url, pid, m, p, b]) => {
      const mod = (await import(/* @vite-ignore */ url)) as {
        routeApiRequest: (url: string, init?: RequestInit) => Promise<Response>
      }
      const headers: Record<string, string> = {}
      if (pid !== null) headers['X-Profile-Id'] = String(pid)
      let payload: BodyInit | undefined
      const form = b as { __form?: { field: string; name: string; type: string; text: string }[] }
      if (form?.__form) {
        const fd = new FormData()
        for (const part of form.__form) {
          if (part.name)
            fd.append(part.field, new File([part.text], part.name, { type: part.type }))
          else fd.append(part.field, part.text)
        }
        payload = fd
      } else if (b !== undefined && b !== null) {
        headers['Content-Type'] = 'application/json'
        payload = JSON.stringify(b)
      }
      const res = await mod.routeApiRequest(p, { method: m, headers, body: payload })
      const text = await res.text()
      let parsed: unknown = text
      try {
        parsed = text ? JSON.parse(text) : null
      } catch {
        // not JSON
      }
      return { status: res.status, body: parsed }
    },
    [chunk, profileId, method, path, body ?? null] as const
  )
}

function apiOf(page: Page, build: string, profileId: () => number | null) {
  const chunk = routerChunk(build)
  const send = async (method: string, path: string, body?: unknown) => {
    const reply = await callRouter(page, chunk, profileId(), method, path, body)
    expect(reply.status, `${method} ${path}: ${JSON.stringify(reply.body)}`).toBeLessThan(300)
    return reply.body
  }
  return {
    get: (path: string) => send('GET', path),
    post: (path: string, body?: unknown) => send('POST', path, body ?? {}),
    put: (path: string, body?: unknown) => send('PUT', path, body ?? {}),
    raw: (method: string, path: string, body?: unknown) =>
      callRouter(page, chunk, profileId(), method, path, body),
  }
}

// ---------------------------------------------------------------------------------------------
// The data, written by the old build
// ---------------------------------------------------------------------------------------------

async function openOldTabWithDemo(page: Page): Promise<void> {
  await page.goto(`${ORIGIN}/robots.txt`)
  await page.evaluate(() => {
    localStorage.setItem('finance_storage_mode', 'serverless')
  })
  await page.goto(`${ORIGIN}/`)
  await expect(page.getByTestId('profile-dropdown-btn')).toContainText('Example', {
    timeout: 120_000,
  })
  await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 60_000 })
}

const ids = { profile: 0 } as Record<string, number>

/**
 * A profile of its own with every kind of row 5.17.6 keeps, made through the old build's API as its
 * pages make them. 5.17.6 has no people ledger (v19), bill payments as rows (v21), loan bills (v24)
 * or entry keys (v23/v25): the example profiles of a later build hold those.
 */
async function writeRichProfile(page: Page, old: string): Promise<void> {
  for (const key of Object.keys(ids)) delete ids[key]
  ids.profile = 0
  const api = apiOf(page, old, () => (ids.profile ? ids.profile : null))
  const created = await api.post('/api/profiles', { name: PROFILE })
  ids.profile = Number(created.id)
  await page.evaluate((pid) => {
    localStorage.setItem('currentProfileId', String(pid))
    sessionStorage.removeItem('tc:tab-profile')
    localStorage.setItem('selectedProfileIds', JSON.stringify([pid]))
  }, ids.profile)

  const category = async (name: string, type: string) =>
    Number((await api.post('/api/categories', { name, type, color: '#aa5500', icon: 'tag' })).id)
  ids.food = await category('Zz Food', 'expense')
  ids.salary = await category('Zz Salary', 'income')
  ids.fun = await category('Zz Fun', 'expense')

  const account = async (body: Row) =>
    Number(
      (
        await api.post('/api/accounts', {
          type: 'giro',
          bank_name: 'Zz Bank',
          currency: 'EUR',
          starting_date: null,
          ...body,
        })
      ).id
    )
  ids.everyday = await account({ name: 'Zz Everyday', balance: 1000, starting_balance: 1000 })
  ids.savings = await account({
    name: 'Zz Savings',
    type: 'savings',
    balance: 200,
    starting_balance: 200,
    starting_date: '2026-01-01',
  })
  ids.card = await account({
    name: 'Zz Cash',
    type: 'cash',
    balance: 80,
    starting_balance: 80,
    starting_date: '2026-02-01',
  })
  await api.post(`/api/accounts/${ids.everyday}/history`, { balance: 980 })

  const tx = async (body: Row) =>
    Number(
      (
        await api.post('/api/transactions', {
          type: 'expense',
          currency: 'EUR',
          category_id: null,
          beneficiary: '',
          payor: '',
          exchange_rate: 1,
          notes: '',
          ...body,
        })
      ).id
    )
  ids.groceries = await tx({
    description: 'Zz coffee and groceries',
    amount: 45.5,
    date: '2026-03-10',
    category_id: ids.food,
    account_id: ids.everyday,
    beneficiary: 'Zz Corner Shop',
    notes: 'two bags',
  })
  ids.pay = await tx({
    type: 'income',
    description: 'Zz pay',
    amount: 2500,
    date: '2026-03-01',
    category_id: ids.salary,
    account_id: ids.everyday,
    payor: 'Zz Employer',
  })
  ids.move = await tx({
    type: 'transfer',
    description: 'Zz to savings',
    amount: 50,
    date: '2026-03-15',
    account_id: ids.everyday,
    transfer_account_id: ids.savings,
  })
  ids.dollars = await tx({
    description: 'Zz dollars',
    amount: 20,
    currency: 'USD',
    exchange_rate: 0.9,
    date: '2026-03-12',
    category_id: ids.fun,
    account_id: ids.card,
  })

  // An import: rows with an import id, which v14 gives source records, and its log.
  await api.post('/api/import/execute', {
    rows: [
      ['2026-03-02', 'Zz imported market', '-12.30', 'Zz Food', 'Zz Everyday', 'expense'],
      ['2026-03-03', 'Zz imported cinema', '-9', 'Zz Fun', 'Zz Everyday', 'expense'],
      ['2026-03-04', 'Zz imported refund', '15', 'Zz Salary', 'Zz Everyday', 'income'],
    ],
    mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
    categoryTypes: { 'Zz Salary': 'income', 'Zz Fun': 'expense', 'Zz Food': 'expense' },
    importId: 'zz-upgrade-import-1',
    defaultCurrency: 'EUR',
  })
  await api.post('/api/import-logs', {
    import_id: 'zz-upgrade-import-1',
    source: 'zz-statement.csv',
    imported: 3,
    duplicates_skipped: 0,
    accounts_created: 0,
    categories_created: 0,
  })

  const tag = Number((await api.post('/api/tags', { name: 'Zz Coffee', color: '#6b4f2a' })).id)
  ids.tag = tag
  await api.post(`/api/tags/${tag}/transactions`, { transactionIds: [ids.groceries, ids.dollars] })
  await api.post('/api/tags/rules', {
    tag_id: tag,
    name: 'Zz coffee runs',
    criteria: { description: 'coffee', descriptionMode: 'contains' },
    auto_apply: false,
  })
  await api.post('/api/categories/mappings', {
    pattern: 'zz grocer',
    category_id: ids.food,
    confidence: 0.9,
  })
  await api.post('/api/budgets', {
    category_id: ids.food,
    amount: 300,
    period: 'monthly',
    start_date: '2026-03-01',
  })
  const goal = await api.post('/api/savings-goals', {
    name: 'Zz Holiday',
    target_amount: 2500.5,
    target_date: '2027-12-01',
    monthly_contribution: 150,
    category_id: null,
  })
  await api.post(`/api/savings-goals/${goal.id}/contribute`, { amount: 125.25 })
  await api.post('/api/retirement-goals', {
    name: 'Zz Retire at 60',
    target_amount: 750000,
    current_amount: 42000.5,
    target_date: '2050-01-01',
    monthly_contribution: 1200,
    expected_return_rate: 6.5,
    current_age: 38,
    retirement_age: 60,
  })
  const plan = await api.get('/api/retirement/settings')
  await api.put('/api/retirement/settings', { ...plan.settings, birthMonth: '1986-04' })

  const bill = async (body: Row) =>
    Number(
      (
        await api.post('/api/bills', {
          amount: 40.25,
          dueDate: '2026-03-15',
          category_id: null,
          frequency: 'monthly',
          autopay: false,
          type: 'bill',
          ...body,
        })
      ).id
    )
  ids.water = await bill({ name: 'Zz Water' })
  ids.power = await bill({ name: 'Zz Power', amount: 61.4, dueDate: '2026-03-20' })
  ids.phone = await bill({ name: 'Zz Phone', amount: 19.99, type: 'subscription' })
  // Mark paid writes the expense and stamps the bill: v21 turns each into a bill payment row.
  await api.post(`/api/bills/${ids.power}/mark-paid`, {})
  await api.post(`/api/bills/${ids.phone}/mark-paid`, {})

  await api.post('/api/recurring', {
    description: 'Zz rent',
    amount: 850.5,
    type: 'expense',
    frequency: 'monthly',
    day_of_month: null,
    next_date: '2026-04-01',
    category_id: null,
    account_id: ids.everyday,
    transfer_account_id: null,
    notes: null,
  })

  const loan = await api.post('/api/loans', {
    name: 'Zz Car',
    principal: 15000,
    interest_rate: 4.5,
    term_months: 60,
    start_date: '2026-01-15',
    rate_periods: [{ rate: 6, start_month: 13, end_month: 24 }],
  })
  ids.loan = Number(loan.id)
  await api.post(`/api/loans/${ids.loan}/rates`, { rate: 3.9, start_month: 25, end_month: 60 })
  await api.post(`/api/loans/${ids.loan}/prepayments`, {
    month: 12,
    amount: 2000,
    note: 'Zz bonus',
  })
  await api.post(`/api/loans/${ids.loan}/prepayments`, { month: 30, amount: 750, note: 'Zz gift' })

  await api.post('/api/housing', {
    property_name: 'Zz flat rent',
    monthly_amount: 850.5,
    due_day: 5,
    due_month: 3,
    autopay: true,
    notes: 'Zz paid to the landlord',
  })
  await api.post('/api/portfolio/holdings', {
    ticker: 'ZZAC',
    shares: 10,
    purchase_price: 100.25,
    purchase_date: '2026-02-10',
    notes: 'Zz first buy',
  })
  await api.post('/api/import-sources', {
    kind: 'google_sheet',
    label: 'Zz bank ledger',
    config: {
      url: 'https://docs.google.com/spreadsheets/d/zz-upgrade-sheet/edit#gid=0',
      sheetName: 'Sheet1',
    },
    mapping: { date: 'Date', description: 'Description', amount: 'Amount', category: 'Category' },
    schedule: 'manual',
  })
  await api.post('/api/receipts/upload', {
    __form: [
      { field: 'receipt', name: 'zz-groceries.pdf', type: 'application/pdf', text: '%PDF-1.4\n' },
      { field: 'transaction_id', name: '', type: '', text: String(ids.groceries) },
    ],
  })
}

/**
 * What the app's own reads answer for the profile: the lists and the loan's detail. Read through
 * a build's router, so the old build's answers can be held against the candidate's.
 */
const VIEWS = [
  '/api/accounts',
  '/api/transactions?limit=500',
  '/api/categories',
  '/api/budgets',
  '/api/savings-goals',
  '/api/retirement-goals',
  '/api/bills',
  '/api/recurring',
  '/api/tags',
  '/api/tags/rules',
  '/api/categories/mappings',
  '/api/housing',
  '/api/portfolio/holdings',
  '/api/import-logs',
  '/api/import-sources',
  '/api/loans',
]

async function views(page: Page, build: string): Promise<Record<string, unknown>> {
  const api = apiOf(page, build, () => ids.profile)
  const out: Record<string, unknown> = {}
  for (const path of VIEWS) out[path] = await api.get(path)
  out[`/api/loans/${ids.loan}`] = await api.get(`/api/loans/${ids.loan}`)
  out[`/api/accounts/${ids.everyday}/history`] = await api.get(
    `/api/accounts/${ids.everyday}/history`
  )
  out[`/api/receipts/transaction/${ids.groceries}`] = await api.get(
    `/api/receipts/transaction/${ids.groceries}`
  )
  return out
}

/**
 * Every value the old build answered, at the same place in the candidate's answer. A field the candidate
 * adds is fine; a list is matched item by item on its id, or by position.
 */
function missingFrom(old: unknown, now: unknown, at = ''): string[] {
  if (old === null || typeof old !== 'object') {
    return JSON.stringify(old) === JSON.stringify(now)
      ? []
      : [`${at}: ${JSON.stringify(old)} -> ${JSON.stringify(now)}`]
  }
  if (now === null || typeof now !== 'object') return [`${at}: gone (${JSON.stringify(now)})`]
  if (Array.isArray(old)) {
    if (!Array.isArray(now)) return [`${at}: no longer a list`]
    const byId = (list: unknown[]) =>
      list.every((x) => x && typeof x === 'object' && 'id' in (x as Row))
        ? new Map(list.map((x) => [String((x as Row).id), x]))
        : null
    const oldIds = byId(old)
    const nowIds = byId(now)
    const out: string[] = []
    if (oldIds && nowIds) {
      for (const [id, item] of oldIds)
        out.push(...missingFrom(item, nowIds.get(id), `${at}[id=${id}]`))
    } else {
      old.forEach((item, i) => out.push(...missingFrom(item, now[i], `${at}[${i}]`)))
    }
    return out
  }
  const out: string[] = []
  for (const [k, v] of Object.entries(old as Row)) {
    out.push(...missingFrom(v, (now as Row)[k], `${at}.${k}`))
  }
  return out
}

/** The visible figures of the loan's card, as a person reads them. */
async function loanCard(page: Page): Promise<Record<string, string>> {
  await page.evaluate(() => {
    window.location.hash = 'loans'
  })
  const card = page.getByTestId('loans-item').filter({
    has: page.getByTestId('loans-item-name').filter({ hasText: 'Zz Car' }),
  })
  await expect(card).toHaveCount(1, { timeout: 30_000 })
  const out: Record<string, string> = {}
  for (const id of ['principal', 'rate', 'monthly', 'remaining', 'payoff', 'total-paid']) {
    const cell = card.getByTestId(`loans-item-${id}`)
    out[id] = (await cell.count()) ? ((await cell.first().textContent()) ?? '').trim() : ''
  }
  return out
}

/** Leave the app (a static file holds no connection), so a dump reads what it left. */
async function leaveApp(page: Page): Promise<void> {
  await page.goto(`${ORIGIN}/robots.txt`)
}

/** What a v13 database must hold after the upgrade beyond what it held. */
function addedSince13(before: Dump, after: Dump): void {
  // The stores v14 to v26 make, and the indexes v23 and v24 add.
  for (const store of [
    'transaction_sources',
    'transfer_reviews',
    'account_anchors',
    'import_choices',
    'people',
    'bill_payments',
    'bill_match_decisions',
    'clientKeyTombstones',
    'loan_payments',
    'loan_match_decisions',
  ]) {
    expect(before.stores[store], `${store} before`).toBeUndefined()
    expect(after.stores[store], `${store} after`).toBeDefined()
  }
  expect(after.indexes.transactions).toContain('by_client_key')
  expect(after.indexes.bills).toContain('by_loan')

  const mine = (store: string) =>
    (after.stores[store] ?? []).filter((r) => r.profile_id === ids.profile)
  // v14: one backfill source per imported row, and none for a row typed in the app.
  const imported = before.stores.transactions.filter(
    (t) => t.profile_id === ids.profile && typeof t.import_id === 'string' && t.import_id !== ''
  )
  expect(imported.length, 'imported rows of the profile').toBeGreaterThanOrEqual(3)
  const sources = mine('transaction_sources')
  expect(sources.map((s) => s.transaction_id).sort()).toEqual(imported.map((t) => t.id).sort())
  expect(new Set(sources.map((s) => s.kind))).toEqual(new Set(['backfill']))
  // v17: an opening anchor for the account with a starting date and rows, none where no day fits.
  const anchors = mine('account_anchors')
  expect(anchors.length, 'opening anchors of the profile').toBeGreaterThan(0)
  for (const a of anchors) expect(a.source).toBe('migrated')
  // v21: each bill Mark paid paid is one payment row, naming the expense it wrote.
  const payments = mine('bill_payments')
  expect(payments.map((p) => p.bill_id).sort()).toEqual([ids.power, ids.phone].sort())
  for (const p of payments) {
    const expense = after.stores.transactions.find((t) => t.id === p.transaction_id)
    expect(expense, `the expense of bill ${String(p.bill_id)}`).toBeDefined()
    expect(expense?.profile_id).toBe(ids.profile)
  }
}

/** Checked on every upgrade: the version, and every store and index there was, with as many rows. */
function expectUpgraded(jump: Jump, before: Dump, after: Dump): void {
  expect(after.version).toBe(TO)
  note(
    'stores added',
    JSON.stringify(Object.keys(after.stores).filter((name) => !(name in before.stores)))
  )
  // Across all profiles, the examples included.
  for (const [store, rows] of Object.entries(before.stores)) {
    for (const index of before.indexes[store]) {
      expect(after.indexes[store], `indexes of ${store}`).toContain(index)
    }
    if (store === 'logs' || store === 'settings') continue
    expect(after.stores[store]?.length, `rows in ${store}`).toBe(rows.length)
  }
  jump.added?.(before, after)
}

/** Rows the upgrade must leave exactly as they were, field by field. */
function expectRowsKept(before: Dump, after: Dump, changes: Changes): void {
  // The app logs and keeps settings as it runs: the rows the old build left are checked, and a
  // setting the new build rewrites on its first load is reported, not failed, below.
  const { missing, changed, allowed } = compareRows(
    before,
    after,
    changes,
    (store) => store === 'logs'
  )
  const settingsChanged = changed.filter((d) => d.store === 'settings')
  const rowChanges = changed.filter((d) => d.store !== 'settings')
  note('allowed upgrade changes', JSON.stringify(allowed))
  note('settings the new build rewrote', JSON.stringify(settingsChanged))
  expect(missing, 'rows the upgrade lost').toEqual([])
  expect(rowChanges, 'fields the upgrade changed').toEqual([])
  // A balance never changes: only the starting balance takes up drift.
  for (const d of allowed) expect(d.field).not.toBe('balance')
}

/** Kept on the test's report and printed, so a run's log says what was found. */
function note(type: string, description: string): void {
  test.info().annotations.push({ type, description })
  // eslint-disable-next-line no-console -- the findings are this case's evidence
  console.log(`NOTE ${test.info().title.slice(0, 40)} | ${type}: ${description}`)
}

// ---------------------------------------------------------------------------------------------
// The cases
// ---------------------------------------------------------------------------------------------

/** One old build's data in the candidate. */
interface Jump {
  /** Its folder in RELEASE_BUILDS_DIR. */
  old: string
  name: string
  /** Fields the upgrade may change on the rows there are. */
  changes: Changes
  /** What the upgrade adds, where this file knows it. */
  added?: (before: Dump, after: Dump) => void
  /** The write that fails once, in the case of the upgrade cut short. */
  failing: 'first bill' | 'second change'
  /** What the old tab says once it gave its database up, and the Reload it offers. */
  told: (tab: Page) => Locator
  reload: (tab: Page) => Locator
}

const JUMPS: Jump[] = [
  {
    old: 'v5176',
    name: '5.17.6',
    changes: CHANGES_FROM_13,
    added: addedSince13,
    failing: 'first bill',
    told: (tab) =>
      tab.getByText(
        'A newer Token Circles is open in another tab. Reload this tab to keep working.'
      ),
    reload: (tab) => tab.getByRole('button', { name: 'Reload' }),
  },
  {
    old: 'previous',
    name: 'the release before',
    changes: {},
    failing: 'second change',
    told: (tab) =>
      tab.getByRole('heading', { name: 'A newer Token Circles is open in another tab' }),
    reload: (tab) => tab.getByTestId('storage-released-reload'),
  },
]

for (const jump of JUMPS) {
  const OLD = jump.old
  const FROM = databaseVersionOf(OLD)

  test.describe(`local-first data of ${jump.name} in the candidate`, () => {
    // Skipped unless prebuilt bundles are given: the cases need two production builds side by side.
    test.skip(
      !has(OLD) || !has(NEW),
      `set RELEASE_BUILDS_DIR to a folder holding ${OLD}/ and ${NEW}/`
    )
    test.setTimeout(420_000)

    test('loads: every row and value as it was, and the app works @release', async ({
      browser,
    }) => {
      const context = await offlineContext(browser)
      let build = OLD
      const page = await context.newPage()
      await serve(page, () => join(BUILDS as string, build))
      const oldProblems = watchConsole(page)

      await openOldTabWithDemo(page)
      await writeRichProfile(page, OLD)
      await page.reload()
      await expect(page.getByTestId('profile-dropdown-btn')).toContainText(PROFILE, {
        timeout: 60_000,
      })
      const oldViews = await views(page, OLD)
      const oldLoan = await loanCard(page)
      await leaveApp(page)
      const before = await dump(page)
      expect(before.version).toBe(FROM)
      note(`v${FROM} rows`, JSON.stringify(counts(before)))
      expect(oldProblems).toEqual([])

      build = NEW
      const problems = watchConsole(page)
      await page.goto(`${ORIGIN}/`)
      await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 120_000 })
      await expect(page.getByTestId('profile-dropdown-btn')).toContainText(PROFILE)

      // The app's reads answer every value the old build answered.
      const newViews = await views(page, NEW)
      const lost = Object.keys(oldViews).flatMap((path) =>
        missingFrom(oldViews[path], newViews[path], path)
      )
      note('answers that differ', JSON.stringify(lost))
      expect(lost, 'values the candidate answers differently').toEqual([])

      // Transactions and Loans render the profile's rows, with the loan's figures as before.
      await page.evaluate(() => {
        window.location.hash = 'transactions'
      })
      await expect(page.getByTestId('transactions-table')).toBeVisible({ timeout: 30_000 })
      // The rows are from March; the list opens on this month.
      const ledger = page.getByTestId('page-transactions')
      await ledger.getByTestId('period-label').click()
      await page.getByTestId('period-pill-all').click()
      await expect(page.getByRole('dialog', { name: 'Choose period' })).toBeHidden()
      await page.getByTestId('transactions-search-input').fill('Zz')
      for (const description of ['Zz coffee and groceries', 'Zz pay', 'Zz imported market']) {
        await expect(
          page.getByTestId('transactions-row').filter({
            has: page.getByTestId('transactions-cell-description').filter({ hasText: description }),
          })
        ).toHaveCount(1, { timeout: 20_000 })
      }
      // The card shows the rate charged today since ed5b721f (`current_rate`, the next payment's), where
      // 5.17.6 showed the rate the loan started at (4.5%); every other figure is as it was.
      const newLoan = await loanCard(page)
      const listed = (newViews['/api/loans'] as Row[]).find((l) => l.id === ids.loan)
      expect(newLoan.rate).toBe(`${String(listed?.current_rate)}%`)
      expect(oldLoan.rate).toBe(OLD === 'v5176' ? '4.5%' : newLoan.rate)
      expect({ ...newLoan, rate: oldLoan.rate }).toEqual(oldLoan)

      // A new entry saves, through the full form as a person fills it.
      await page.evaluate(() => {
        window.location.hash = 'transactions'
      })
      await expect(page.getByTestId('transactions-table')).toBeVisible({ timeout: 30_000 })
      await openFullTransactionForm(page)
      await page.getByTestId('tx-description').fill('Zz after the upgrade')
      await setAmount(page.getByTestId('tx-amount'), '7.25')
      await choose(page, 'tx-category', { value: String(ids.food) })
      // Not Zz Everyday: since v17 its balance of 980 is a check made today, which today's entries keep.
      await choose(page, 'tx-account', { value: String(ids.card) })
      await page.getByTestId('tx-save-btn').click()
      await expect(page.getByTestId('tx-modal')).toBeHidden({ timeout: 20_000 })
      await expect(
        page.getByTestId('transactions-row').filter({
          has: page
            .getByTestId('transactions-cell-description')
            .filter({ hasText: 'Zz after the upgrade' }),
        })
      ).toHaveCount(1, { timeout: 20_000 })
      await page.evaluate(() => {
        window.location.hash = 'dashboard'
      })
      await expect(page.getByTestId('dashboard-container')).toBeVisible()

      await leaveApp(page)
      const after = await dump(page)
      note(`v${TO} rows`, JSON.stringify(counts(after)))
      // The new entry is the one row more, and has the key v23 indexes.
      const added = after.stores.transactions.filter(
        (t) => !before.stores.transactions.some((b) => b.id === t.id)
      )
      expect(added.map((t) => t.description)).toEqual(['Zz after the upgrade'])
      expect(added[0].profile_id).toBe(ids.profile)
      expect(typeof added[0].client_key).toBe('string')
      after.stores.transactions = after.stores.transactions.filter((t) => t !== added[0])
      // The account the entry moved is checked for everything but its balance.
      const exceptItsBalance = (d: Dump): Dump => ({
        ...d,
        stores: {
          ...d.stores,
          accounts: d.stores.accounts.map((a) =>
            a.id === ids.card ? { ...a, balance: undefined } : a
          ),
        },
      })
      expectUpgraded(jump, before, after)
      expectRowsKept(exceptItsBalance(before), exceptItsBalance(after), jump.changes)
      const cash = (d: Dump) => Number(d.stores.accounts.find((a) => a.id === ids.card)?.balance)
      expect(cash(after)).toBeCloseTo(cash(before) - 7.25, 2)
      expect(problems).toEqual([])
      await context.close()
    })

    test('an old tab still open: it lets go, says to reload, and nothing is lost @release', async ({
      browser,
    }) => {
      // A release that leaves the database's version alone has no upgrade to test.
      test.skip(FROM === TO, 'both builds open the same database version: nothing upgrades')
      const context = await offlineContext(browser)
      let oldBuild = OLD
      const oldTab = await context.newPage()
      await serve(oldTab, () => join(BUILDS as string, oldBuild))
      await openOldTabWithDemo(oldTab)
      await writeRichProfile(oldTab, OLD)
      await oldTab.reload()
      await expect(oldTab.getByTestId('profile-dropdown-btn')).toContainText(PROFILE, {
        timeout: 60_000,
      })
      await expect(oldTab.getByTestId('dashboard-container')).toBeVisible({ timeout: 60_000 })
      // The old tab's last write, just before the new build opens.
      const last = await apiOf(oldTab, OLD, () => ids.profile).post('/api/transactions', {
        type: 'expense',
        description: 'Zz last write in the old tab',
        amount: 3.3,
        currency: 'EUR',
        date: '2026-03-18',
        category_id: ids.food,
        account_id: ids.everyday,
        beneficiary: '',
        payor: '',
        exchange_rate: 1,
        notes: '',
      })
      const before = await dump(oldTab)
      expect(before.version).toBe(FROM)

      const newTab = await tabOn(context, NEW)
      const problems = watchConsole(newTab)
      await newTab.goto(`${ORIGIN}/`)
      // The old build closes its connection when asked (its `blocking`), so the upgrade does not wait.
      await expect(newTab.getByTestId('dashboard-container')).toBeVisible({ timeout: 120_000 })
      await expect(
        newTab.getByText('Close your other Token Circles tabs to finish updating this one.')
      ).toBeHidden()

      // The old tab is told, on screen, and offered the reload.
      await expect(jump.told(oldTab)).toBeVisible({ timeout: 30_000 })
      // A write in the old tab now waits instead of landing anywhere (its getDB).
      const stuck = await oldTab.evaluate(async (chunk) => {
        const mod = (await import(/* @vite-ignore */ chunk)) as {
          routeApiRequest: (url: string, init?: RequestInit) => Promise<Response>
        }
        const settled = mod
          .routeApiRequest('/api/transactions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'expense',
              description: 'Zz write after the release',
              amount: 1,
              currency: 'EUR',
              date: '2026-03-19',
              exchange_rate: 1,
            }),
          })
          .then((r) => `answered ${r.status}`)
        const timeout = new Promise<string>((resolve) => {
          setTimeout(() => {
            resolve('waiting')
          }, 5000)
        })
        return Promise.race([settled, timeout])
      }, routerChunk(OLD))
      expect(stuck).toBe('waiting')

      // Its Reload gets the new build (in production the new index.html), on the upgraded data.
      await oldTab.unroute('**/*')
      oldBuild = NEW
      await serve(oldTab, () => join(BUILDS as string, oldBuild))
      await jump.reload(oldTab).click()
      await expect(oldTab.getByTestId('dashboard-container')).toBeVisible({ timeout: 120_000 })
      await expect(oldTab.getByTestId('profile-dropdown-btn')).toContainText(PROFILE)

      await newTab.close()
      await leaveApp(oldTab)
      const after = await dump(oldTab)
      expect(after.stores.transactions.find((t) => t.id === Number(last.id))?.description).toBe(
        'Zz last write in the old tab'
      )
      expect(
        after.stores.transactions.some((t) => t.description === 'Zz write after the release')
      ).toBe(false)
      expectUpgraded(jump, before, after)
      expectRowsKept(before, after, jump.changes)
      expect(problems).toEqual([])
      await context.close()
    })

    test('an upgrade cut short leaves the data as it was, and Try again finishes it @release', async ({
      browser,
    }) => {
      // A release that leaves the database's version alone has no upgrade to test.
      test.skip(FROM === TO, 'both builds open the same database version: nothing upgrades')
      const context = await offlineContext(browser)
      let build = OLD
      const page = await context.newPage()
      await serve(page, () => join(BUILDS as string, build))
      await openOldTabWithDemo(page)
      await writeRichProfile(page, OLD)
      await leaveApp(page)
      const before = await dump(page)
      expect(before.version).toBe(FROM)

      // One write of the upgrade fails, with others before it in the same transaction. From v13 it is
      // the first bill v21 rewrites, after v14's sources, v17's anchors and account fields and v21's
      // payment rows; else the second thing the upgrade does, whatever it is. A write the browser
      // refuses (a quota error, say) is what this stands for. Only once: the flag lives on the page,
      // so Try again, in the same page, runs clean.
      await page.addInitScript((failing) => {
        const w = window as unknown as { __cutShort?: boolean }
        let done = 0
        const fail = (upgrading: boolean, store: string) => {
          if (!upgrading || w.__cutShort) return
          done += 1
          if (failing === 'first bill' ? store !== 'bills' : done !== 2) return
          w.__cutShort = true
          throw new DOMException('Zz the disk is full', 'QuotaExceededError')
        }
        /* eslint-disable @typescript-eslint/unbound-method -- called with apply below */
        const { put, createIndex } = IDBObjectStore.prototype
        const { createObjectStore } = IDBDatabase.prototype
        /* eslint-enable @typescript-eslint/unbound-method */
        IDBObjectStore.prototype.put = function (
          this: IDBObjectStore,
          ...args: [unknown, IDBValidKey?]
        ) {
          fail(this.transaction.mode === 'versionchange', this.name)
          return put.apply(this, args)
        } as typeof put
        if (failing === 'first bill') return
        // Both exist only while a database upgrades.
        IDBObjectStore.prototype.createIndex = function (
          this: IDBObjectStore,
          ...args: Parameters<typeof createIndex>
        ) {
          fail(true, this.name)
          return createIndex.apply(this, args)
        } as typeof createIndex
        IDBDatabase.prototype.createObjectStore = function (
          this: IDBDatabase,
          ...args: Parameters<typeof createObjectStore>
        ) {
          fail(true, args[0])
          return createObjectStore.apply(this, args)
        } as typeof createObjectStore
      }, jump.failing)
      build = NEW
      const problems = watchConsole(page)
      await page.goto(`${ORIGIN}/`)
      const failure = page.getByTestId('boot-failure')
      await expect(failure).toBeVisible({ timeout: 120_000 })
      await expect(failure).toContainText(
        'Updating the data on this device stopped partway, so your data is unchanged. Try again.'
      )
      expect(await page.evaluate(() => (window as { __cutShort?: boolean }).__cutShort)).toBe(true)

      // Unchanged: the old version, no store of the later ones, every row as it was.
      const halfway = await dump(page)
      expect(halfway.version).toBe(FROM)
      expect(Object.keys(halfway.stores).sort()).toEqual(Object.keys(before.stores).sort())
      expect(halfway.stores).toEqual(before.stores)
      expect(halfway.indexes).toEqual(before.indexes)

      await page.getByTestId('boot-failure-retry').click()
      await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 120_000 })
      await leaveApp(page)
      const after = await dump(page)
      expectUpgraded(jump, before, after)
      expectRowsKept(before, after, jump.changes)
      expect(problems.filter((p) => !/stopped before it finished/.test(p))).toEqual([])
      expect(problems.filter((p) => /stopped before it finished/.test(p))).toHaveLength(1)
      await context.close()
    })

    test('a tab killed in the middle of the upgrade leaves the data whole @release', async ({
      browser,
    }) => {
      // A release that leaves the database's version alone has no upgrade to test.
      test.skip(FROM === TO, 'both builds open the same database version: nothing upgrades')
      const context = await offlineContext(browser)
      let build = OLD
      const page = await context.newPage()
      await serve(page, () => join(BUILDS as string, build))
      await openOldTabWithDemo(page)
      await writeRichProfile(page, OLD)
      // Enough rows for the upgrade to take a while: the old build's own bulk path is the import.
      const api = apiOf(page, OLD, () => ids.profile)
      for (let batch = 0; batch < 4; batch += 1) {
        const rows = Array.from({ length: 1500 }, (_, i) => [
          `2025-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
          `Zz bulk ${batch}-${i}`,
          `-${(i % 90) + 1}.${String(i % 100).padStart(2, '0')}`,
          'Zz Food',
          'Zz Everyday',
          'expense',
        ])
        await api.post('/api/import/execute', {
          rows,
          mapping: {
            date: 0,
            description: 1,
            amount: 2,
            category: 3,
            means_of_payment: 4,
            type: 5,
          },
          categoryTypes: { 'Zz Food': 'expense' },
          importId: `zz-bulk-${batch}`,
          defaultCurrency: 'EUR',
        })
      }
      await leaveApp(page)
      const before = await dump(page)
      expect(before.version).toBe(FROM)
      note(`v${FROM} rows`, JSON.stringify(counts(before)))

      // The renderer is killed the moment the upgrade says it started, as closing the tab or the
      // phone killing the browser would.
      const cdp = await context.newCDPSession(page)
      let crashedAt = 0
      await page.exposeBinding('__zzUpgradeStarted', async () => {
        crashedAt = Date.now()
        await cdp.send('Page.crash').catch(() => undefined)
      })
      await page.addInitScript(() => {
        window.addEventListener('tc:storage-upgrading', () => {
          void (
            window as unknown as { __zzUpgradeStarted: () => Promise<void> }
          ).__zzUpgradeStarted()
        })
      })
      build = NEW
      page.on('crash', () => undefined)
      await page.goto(`${ORIGIN}/`).catch(() => undefined)
      await expect.poll(() => crashedAt, { timeout: 60_000 }).toBeGreaterThan(0)
      await page.waitForEvent('crash', { timeout: 30_000 }).catch(() => undefined)

      const reader = await tabOn(context, OLD)
      await reader.goto(`${ORIGIN}/robots.txt`)
      const halfway = await dump(reader)
      note('version after the kill', String(halfway.version))
      if (halfway.version === FROM) {
        expect(halfway.stores).toEqual(before.stores)
        expect(halfway.indexes).toEqual(before.indexes)
      } else {
        // The upgrade outran the kill: it then has to be complete, never partway.
        expect(halfway.version).toBe(TO)
        expectUpgraded(jump, before, halfway)
      }

      // The next load upgrades from wherever it is, and nothing is lost.
      const again = await tabOn(context, NEW)
      await again.goto(`${ORIGIN}/`)
      await expect(again.getByTestId('dashboard-container')).toBeVisible({ timeout: 180_000 })
      await leaveApp(again)
      const after = await dump(again)
      expectUpgraded(jump, before, after)
      expectRowsKept(before, after, jump.changes)
      await context.close()
    })

    test('opened once more by the old build: it says so, offers no deletion, changes nothing @release', async ({
      browser,
    }) => {
      // A release that leaves the database's version alone has no upgrade to test.
      test.skip(FROM === TO, 'both builds open the same database version: nothing upgrades')
      // Known, and no deploy goes back to that build (.claude/skills/prod-update, Rollback).
      test.skip(
        OLD === 'v5176',
        'the crash screen of 5.17.6 is what it is: no deploy goes back to it'
      )
      const context = await offlineContext(browser)
      let build = OLD
      const page = await context.newPage()
      await serve(page, () => join(BUILDS as string, build))
      await openOldTabWithDemo(page)
      await writeRichProfile(page, OLD)
      build = NEW
      await page.reload()
      await expect(page.getByTestId('dashboard-container')).toBeVisible({ timeout: 120_000 })
      await leaveApp(page)
      const before = await dump(page)
      expect(before.version).toBe(TO)

      build = OLD
      await page.goto(`${ORIGIN}/`)
      const failure = page.getByTestId('boot-failure')
      await expect(failure).toContainText(
        'A newer Token Circles updated the data on this device. Reload to keep working.',
        { timeout: 60_000 }
      )
      await expect(
        failure.getByRole('button', { name: /clear|delete|reset|start over/i })
      ).toHaveCount(0)
      await leaveApp(page)
      const after = await dump(page)
      expect(after.version).toBe(TO)
      expectRowsKept(before, after, {})
      await context.close()
    })
  })
}
