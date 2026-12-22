import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'
import { DIFFERENCES } from '../../../../../shared/contract/differences'
import { namedDifferences, samplePaths, unsent } from '../../../../../shared/contract/guard'
import { outbound } from '../../../../../shared/contract/outbound'
import { CONTRACT_ROUTES, LOCAL_ONLY, UNCOVERED } from '../../../../../shared/contract/routes'
import { SCENARIOS } from '../../../../../shared/contract/scenarios'
import { readUploadedSheet } from '../../../../../shared/importUpload'
import { recordStops, stopWriter } from '../handlers/remembered'
import { teachWriter } from '../handlers/teach'

const writeTeaching = teachWriter.writeTeaching
import { bankImportRulesKey, getDB } from '../idb.js'
import { localRoutes, routeApiRequest } from '../localApiRouter.js'
import type { Hit, RouteKey } from '../../../../../shared/contract/guard'
import type {
  ContractApi,
  Expect,
  Method,
  Owned,
  Reply,
  StoredKind,
} from '../../../../../shared/contract/types'
import type { UploadRequest } from '../handlers/uploadRead'

// The CRUD contract (shared/contract) against local-first: the real router and handlers on
// IndexedDB (fake-indexeddb, src/test-setup.ts). The Worker runs the same scenarios in
// worker/test/contract.test.ts. The last block checks that the scenarios sent every contract
// route, and that every route local-first serves is on a list.

// The browser's calendar is local-first's "today" and "this month" (#603). The Worker runner sends
// no X-Time-Zone, so the Worker's calendar is UTC's; local-first runs on UTC too, so both runtimes
// read one calendar whatever the machine's zone. A date bug that only shows in some zone is pinned
// by a test of its own in that zone (endOfNextMonth.test.ts, forecastHistoryLabels.test.ts).
const hostZone = process.env.TZ
process.env.TZ = 'UTC'
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

// Local-first's own requests to other services (a spreadsheet) are answered from
// shared/contract/outbound.ts, so no scenario reaches the network; anything else fails it.
beforeAll(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) =>
    outbound(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
  )
})
afterAll(() => {
  vi.restoreAllMocks()
})

// jsdom decodes no images and runs no Web Workers, and local-first's PDF reports draw their charts
// with both (clientPdfReports.ts). Here an image fails to decode and the chart worker answers with
// no chart, so a report is made without its charts, as a browser that cannot draw one makes it.
// Its bytes still arrive: the handler answers them as an ArrayBuffer, not as jsdom's Blob. The
// thread an uploaded file is read on (workers/uploadReader.ts) answers as that thread does, with
// the shared reader.
class UndecodableImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  set src(_url: string) {
    setTimeout(() => this.onerror?.(), 0)
  }
}
class StandInWorker {
  onmessage: ((event: MessageEvent) => void) | null = null
  private listeners: ((event: MessageEvent) => void)[] = []
  private readonly readsUploads: boolean
  constructor(url: URL | string) {
    this.readsUploads = String(url).includes('uploadReader')
  }
  addEventListener(_type: string, listener: (event: MessageEvent) => void) {
    this.listeners.push(listener)
  }
  removeEventListener(_type: string, listener: (event: MessageEvent) => void) {
    this.listeners = this.listeners.filter((l) => l !== listener)
  }
  postMessage(request: { id: number } | UploadRequest) {
    setTimeout(() => {
      if (this.readsUploads && 'file' in request) {
        const data = readUploadedSheet(XLSX, request.file, request.requested)
        this.onmessage?.({ data } as MessageEvent)
        return
      }
      const id = 'id' in request ? request.id : undefined
      for (const listener of [...this.listeners]) listener({ data: { id } } as MessageEvent)
    }, 0)
  }
  terminate() {}
}
beforeAll(() => {
  vi.stubGlobal('Image', UndecodableImage)
  vi.stubGlobal('Worker', StandInWorker)
})
afterAll(() => {
  vi.unstubAllGlobals()
})

const hits: Hit[] = []
let ran = 0
const total = Object.values(SCENARIOS).reduce((n, list) => n + list.length, 0)

/** Which profile headers a request carries: the active profile's, both of the household's, none. */
type Scope = 'active' | 'household' | 'none'

function apiFor(
  profile: number,
  partner: () => ContractApi,
  scope: Scope = 'active',
  row?: number
): ContractApi {
  const send = async (method: Method, path: string, body?: unknown): Promise<Reply> => {
    // What the app has in place while this profile is the active one, and the household's
    // selection when both are selected: also while it changes a row of another profile, which the
    // household view showed it (ContractApi.rowOf).
    const selected =
      scope === 'household' || row !== undefined ? [profile, partner().profile] : [profile]
    localStorage.setItem('currentProfileId', String(profile))
    localStorage.setItem('selectedProfileIds', JSON.stringify(selected))
    const form = body instanceof FormData
    const res = await routeApiRequest(`http://localhost${path}`, {
      method,
      headers: {
        ...(form ? {} : { 'Content-Type': 'application/json' }),
        ...(scope === 'none' ? {} : { 'X-Profile-Id': String(row ?? profile) }),
        ...(scope === 'household' ? { 'X-Profile-Ids': JSON.stringify(selected) } : {}),
      },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    })
    const text = await res.text()
    let parsed: unknown = text
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      // Not JSON: the scenario gets the text.
    }
    hits.push({ method, path, status: res.status })
    return { status: res.status, body: parsed, type: res.headers.get('Content-Type') ?? '' }
  }
  const api: ContractApi = {
    runtime: 'local',
    profile,
    get: (path) => send('GET', path),
    post: (path, body) => send('POST', path, body),
    put: (path, body) => send('PUT', path, body),
    patch: (path, body) => send('PATCH', path, body),
    delete: (path, body) => send('DELETE', path, body),
    get other() {
      return partner()
    },
    as: (id) => apiFor(id, () => api),
    get unscoped() {
      return apiFor(profile, partner, 'none')
    },
    get household() {
      return apiFor(profile, partner, 'household')
    },
    rowOf: (id) => apiFor(profile, partner, 'active', id),
    stored,
    breakStops: (broken) => {
      stopWriter.recordStops = broken
        ? () => Promise.reject(new Error('a stop that cannot be written'))
        : recordStops
    },
    breakTeach: (broken) => {
      teachWriter.writeTeaching = broken
        ? () => Promise.reject(new Error('a teach that cannot be written'))
        : writeTeaching
    },
  }
  return api
}

/** Each profile-scoped kind `stored` counts, by its object store. */
const PROFILE_STORES: Partial<Record<StoredKind, string>> = {
  accounts: 'accounts',
  'balance anchors': 'account_anchors',
  bills: 'bills',
  budgets: 'budgets',
  categories: 'categories',
  'category mappings': 'categoryMappings',
  goals: 'goals',
  holdings: 'portfolioHoldings',
  housing: 'housings',
  'import choices': 'import_choices',
  'import logs': 'import_logs',
  'import sources': 'import_sources',
  loans: 'loans',
  receipts: 'receipts',
  recurring: 'recurring',
  'retirement goals': 'retirement_goals',
  'tag rules': 'tagRules',
  tags: 'tags',
  'transaction sources': 'transaction_sources',
  transactions: 'transactions',
  'transfer reviews': 'transfer_reviews',
  'bill payments': 'bill_payments',
  'bill match decisions': 'bill_match_decisions',
  'loan payments': 'loan_payments',
  'loan match decisions': 'loan_match_decisions',
}

type Row = Record<string, unknown>

/**
 * What IndexedDB holds for a profile (ContractApi.stored). A loan carries its rate periods and
 * extra payments, and a transaction its tag ids, so those are counted inside the rows still there.
 *
 * A restore gives every row its old id back, under the restored profile, so an id is counted for
 * this profile only while its row is this profile's: the replaced profile does not count what the
 * restore put back. A balance entry whose account is gone still counts: it was left behind.
 */
async function stored(profile: number, owned: Owned = {}): Promise<Record<StoredKind, number>> {
  const db = await getDB()
  const all = async (store: string) => (await db.getAll(store as never)) as Row[]
  const counts: Partial<Record<StoredKind, number>> = {}
  for (const [kind, store] of Object.entries(PROFILE_STORES)) {
    counts[kind as StoredKind] = (await all(store)).filter((r) => r.profile_id === profile).length
  }
  counts['retirement settings'] = (await db.get('settings', `retirement_settings:${profile}`))
    ? 1
    : 0
  counts['guidance answers'] = (await db.get('settings', `guidance:${profile}`)) ? 1 : 0
  // The import rule set is a setting of the profile here, a row of bank_import_rules there.
  counts['import rules'] = (await db.get('settings', bankImportRulesKey(profile))) ? 1 : 0
  const within = (rows: Row[], ids: readonly number[] = []) =>
    rows.filter((r) => ids.includes(Number(r.id)) && r.profile_id === profile)
  const lengthOf = (value: unknown) => (Array.isArray(value) ? value.length : 0)
  const loans = within(await all('loans'), owned.loans)
  counts['loan rate periods'] = loans.reduce((n, l) => n + lengthOf(l.rate_periods), 0)
  counts['loan extra payments'] = loans.reduce((n, l) => n + lengthOf(l.prepayments), 0)
  counts['loan insurances'] = loans.reduce((n, l) => n + lengthOf(l.insurances), 0)
  counts['loan fees'] = loans.reduce((n, l) => n + lengthOf(l.fees), 0)
  const elsewhere = new Set(
    (await all('accounts')).filter((a) => a.profile_id !== profile).map((a) => Number(a.id))
  )
  counts['balance history'] = (await all('balanceHistory')).filter(
    (r) =>
      (owned.accounts ?? []).includes(Number(r.account_id)) && !elsewhere.has(Number(r.account_id))
  ).length
  counts['transaction tags'] = within(await all('transactions'), owned.transactions).reduce(
    (n, t) => n + lengthOf(t.tag_ids),
    0
  )
  return counts as Record<StoredKind, number>
}

/** An empty browser with two profiles. Every scenario starts from one. */
async function person(): Promise<ContractApi> {
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01' })
  await db.add('profiles', { id: 2, name: 'Partner', created_at: '2026-01-01' })
  const mine: ContractApi = apiFor(1, () => theirs)
  const theirs: ContractApi = apiFor(2, () => mine)
  return mine
}

for (const [entity, list] of Object.entries(SCENARIOS)) {
  describe(`contract: ${entity}`, () => {
    for (const s of list) {
      it(s.name, async () => {
        expect.hasAssertions()
        await s.run(await person(), expect as unknown as Expect)
        ran += 1
      })
    }
  })
}

function expectEveryRouteSent() {
  const missing = unsent(CONTRACT_ROUTES, hits)
  expect(
    missing.filter((k) => !UNCOVERED.includes(k)),
    'no scenario sends these'
  ).toEqual([])
  expect(
    UNCOVERED.filter((k) => !missing.includes(k)),
    'a scenario sends these now: take them off UNCOVERED'
  ).toEqual([])
}
let routesChecked = false

// A shuffled run (--sequence.shuffle) can reach the check below before the scenarios, which then
// skips itself. This hook runs after every test in the file, so it makes the check instead.
afterAll(() => {
  if (ran === total && !routesChecked) expectEveryRouteSent()
})

describe('contract: every route', () => {
  it('sends every contract route, and each answers 2xx', (ctx) => {
    // A filtered or failed run sent fewer routes than a full one: it proves nothing here.
    if (ran < total) ctx.skip(`${ran} of ${total} scenarios had run`)
    routesChecked = true
    expectEveryRouteSent()
  })

  it('serves every contract route, and lists every route it serves', () => {
    const serves = (key: RouteKey, route: (typeof localRoutes)[number]) =>
      route.methods.includes(key.slice(0, key.indexOf(' '))) &&
      samplePaths(key).some((p) => route.pattern.test(p.replace(/^\/api/, '')))
    expect(
      CONTRACT_ROUTES.filter((k) => !localRoutes.some((r) => serves(k, r))),
      'contract routes local-first does not serve'
    ).toEqual([])
    const unlisted = localRoutes.flatMap((r) =>
      r.methods
        .filter(
          (m) =>
            !CONTRACT_ROUTES.some((k) => k.startsWith(`${m} `) && serves(k, r)) &&
            !(`${m} ${r.pattern.source}` in LOCAL_ONLY)
        )
        .map((m) => `${m} ${r.pattern.source}`)
    )
    expect(unlisted, 'routes on no list in shared/contract/routes.ts').toEqual([])
  })

  it('lists no route it does not serve', () => {
    const served = new Set(
      localRoutes.flatMap((r) => r.methods.map((m) => `${m} ${r.pattern.source}`))
    )
    expect(
      Object.keys(LOCAL_ONLY).filter((k) => !served.has(k)),
      'routes LOCAL_ONLY lists that local-first does not serve'
    ).toEqual([])
  })

  it('pins every difference it lists, and lists every difference it pins', () => {
    const sources = import.meta.glob('../../../../../shared/contract/**/*.ts', {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>
    const named = new Set(
      Object.entries(sources)
        .filter(([path]) => !path.endsWith('/differences.ts'))
        .flatMap(([, source]) => namedDifferences(source))
    )
    expect(named.size, 'the scenario sources were read').toBeGreaterThan(0)
    expect(
      [...named].filter((id) => !(id in DIFFERENCES)),
      'DIFFERENCE comments with no entry in shared/contract/differences.ts'
    ).toEqual([])
    expect(
      Object.keys(DIFFERENCES).filter((id) => !named.has(id)),
      'entries in shared/contract/differences.ts that no scenario names'
    ).toEqual([])
  })
})
