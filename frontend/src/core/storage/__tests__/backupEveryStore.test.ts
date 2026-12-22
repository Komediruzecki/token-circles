/**
 * Local-first's whole backup, store by store: the twin of worker/test/backup-every-table.test.ts.
 * A rich browser (shared/contract/richAccount.ts) is backed up as Settings does (GET /api/export
 * with no profile header), the database is emptied down to a fresh browser's one profile, the file
 * is restored as Settings restores it (the adapter's importData), and every object store is
 * compared, row by row, with what it held before.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'
import { outbound } from '../../../../../shared/contract/outbound'
import { DELETED_KEY, fillRichAccount, KEPT_KEY } from '../../../../../shared/contract/richAccount'
import { canonical, describeDiff, diffTables } from '../../../../../shared/contract/tableDiff'
import { readUploadedSheet } from '../../../../../shared/importUpload'
import { getDB, IndexedDBAdapter } from '../idb.js'
import { routeApiRequest } from '../localApiRouter.js'
import type { Row, Tables } from '../../../../../shared/contract/tableDiff'
import type { ContractApi, Expect, Method, Reply } from '../../../../../shared/contract/types'
import type { ExportData } from '../../../types/storage'
import type { UploadRequest } from '../handlers/uploadRead'

const hostZone = process.env.TZ
process.env.TZ = 'UTC'
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

beforeAll(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) =>
    outbound(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
  )
})
afterAll(() => {
  vi.restoreAllMocks()
})

// As contract.test.ts: jsdom decodes no image, and has no Worker.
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

/** What a run found, in its log: the file's contents and every store's difference. */
function report(text: string): void {
  // eslint-disable-next-line no-console -- the findings are this test's evidence
  console.log(text)
}

type Scope = 'active' | 'household' | 'none'

function apiFor(
  profile: number,
  partner: () => ContractApi,
  scope: Scope = 'active',
  row?: number
): ContractApi {
  const send = async (method: Method, path: string, body?: unknown): Promise<Reply> => {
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
      // Not JSON.
    }
    return { status: res.status, body: parsed, type: res.headers.get('Content-Type') ?? '' }
  }
  const api: ContractApi = {
    runtime: 'local',
    profile,
    get: (path) => send('GET', path),
    post: (path, body) => send('POST', path, body),
    put: (path, body) => send('PUT', path, body),
    patch: (path, body) => send('PATCH', path, body),
    delete: (path) => send('DELETE', path),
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
    stored: () => Promise.reject(new Error('not used here')),
  }
  return api
}

/** Every store's rows; a receipt's bytes as text, so two copies compare by what they hold. */
async function dump(): Promise<Tables> {
  const db = await getDB()
  const out: Tables = {}
  for (const name of Array.from(db.objectStoreNames)) {
    const rows = (await db.getAll(name as never)) as Row[]
    out[name] = rows.map((row) => {
      const plain: Row = {}
      for (const [k, v] of Object.entries(row)) {
        plain[k] =
          v instanceof ArrayBuffer || ArrayBuffer.isView(v)
            ? { bytes: new TextDecoder().decode(v as ArrayBuffer) }
            : v
      }
      return plain
    })
  }
  return out
}

async function emptyBrowser(): Promise<void> {
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  localStorage.clear()
}

/** A row's keys that name another row, in IndexedDB as the Worker's columns do. */
const NAMED: Record<string, string> = {
  profile_id: 'profiles',
  account_id: 'accounts',
  transfer_account_id: 'accounts',
  proposed_from_account_id: 'accounts',
  proposed_to_account_id: 'accounts',
  category_id: 'categories',
  transaction_id: 'transactions',
  first_transaction_id: 'transactions',
  second_transaction_id: 'transactions',
  bill_id: 'bills',
  loan_id: 'loans',
  person_id: 'people',
  forgives_person_id: 'people',
  tag_id: 'tags',
  first_source_id: 'transaction_sources',
  second_source_id: 'transaction_sources',
}

/**
 * What a restore writes out in full that the app wrote by leaving it out: a transaction's absent
 * person, forgive and loan role are null and its absent tags an empty list, and each of a loan's
 * rate periods, extra payments, policies and fees names its loan. Read the same either way
 * (handlers/normalize.ts); evened out here so every other difference shows.
 */
function evenOut(tables: Tables): Tables {
  const out: Tables = { ...tables }
  out.transactions = (tables.transactions ?? []).map((t) => ({
    ...t,
    person_id: t.person_id ?? null,
    forgives_person_id: t.forgives_person_id ?? null,
    loan_role: t.loan_role ?? null,
    tag_ids: t.tag_ids ?? [],
  }))
  out.loans = (tables.loans ?? []).map((loan) => {
    const next: Row = { ...loan }
    for (const key of ['rate_periods', 'prepayments', 'insurances', 'fees']) {
      if (Array.isArray(loan[key])) {
        next[key] = (loan[key] as Row[]).map(({ loan_id: _loan, ...rest }) => rest)
      }
    }
    return next
  })
  return out
}

describe("local-first's whole backup, every object store", () => {
  it('restores into a fresh browser every row it should, and nothing it should not', async () => {
    await emptyBrowser()
    const db = await getDB()
    await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01' })
    await db.add('profiles', { id: 2, name: 'Partner', created_at: '2026-01-01' })
    const mine: ContractApi = apiFor(1, () => theirs)
    const theirs: ContractApi = apiFor(2, () => mine)
    await fillRichAccount(mine, expect as unknown as Expect)
    const before = await dump()

    const taken = await mine.unscoped.get('/api/export')
    expect(taken.status).toBe(200)
    const file = taken.body as ExportData
    report(`BACKUP-FILE-KEYS ${JSON.stringify(Object.keys(file).sort())}`)
    report(
      `BACKUP-FILE-COUNTS ${JSON.stringify(
        Object.fromEntries(
          Object.entries(file).map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v])
        )
      )}`
    )

    // A fresh browser: nothing in it but the one profile local-first starts with.
    await emptyBrowser()
    await (await getDB()).add('profiles', { id: 1, name: 'Personal', created_at: '2026-12-20' })
    localStorage.setItem('currentProfileId', '1')
    const outcome = await new IndexedDBAdapter().importData(JSON.parse(JSON.stringify(file)))
    report(`RESTORE-ANSWER ${JSON.stringify(outcome)}`)
    const after = await dump()

    report(
      `STORE-COUNTS ${JSON.stringify(
        Object.fromEntries(
          [...new Set([...Object.keys(before), ...Object.keys(after)])].map((s) => [
            s,
            [before[s]?.length ?? 0, after[s]?.length ?? 0],
          ])
        )
      )}`
    )
    const raw = diffTables(before, after)
    report(`STORE-DIFF-RAW\n${describeDiff(raw).join('\n')}`)
    const refOf = (_store: string, key: string) => NAMED[key] ?? null
    const byLabel = (store: string) => store === 'profiles'
    const diffs = diffTables(
      canonical(evenOut(before), refOf, () => false, byLabel),
      canonical(evenOut(after), refOf, () => false, byLabel)
    )
    report(`STORE-DIFF\n${describeDiff(diffs).join('\n')}`)

    // Every difference, pinned.
    const summary = Object.fromEntries(
      diffs.map((d) => [
        d.table,
        {
          rows: [d.before, d.after],
          fields: [...new Set(d.changed.flatMap((c) => Object.keys(c.fields)))].sort(),
          unpaired: [d.onlyBefore.length, d.onlyAfter.length],
        },
      ])
    )
    expect(summary).toEqual({
      // Not carried: the Worker's restore takes them too (worker migration 0064).
      clientKeyTombstones: { rows: [1, 0], fields: [], unpaired: [1, 0] },
      // A profile's settings are keyed by its id, which the restore gives out again; and the
      // restore writes the defaults the file's settings carried, and keeps the file's rows in the
      // backup extensions (below).
      settings: { rows: [10, 13], fields: ['key'], unpaired: [0, 3] },
      // The pair key is the two source ids, which the restore gives out again.
      transfer_reviews: { rows: [2, 2], fields: ['pair_key'], unpaired: [0, 0] },
    })
    for (const review of after.transfer_reviews) {
      expect(String(review.pair_key)).toBe(
        `${String(review.first_source_id)}:${String(review.second_source_id)}`
      )
    }
    expect(outcome.profiles_made_private).toEqual([])

    // Each profile's settings came back under its new id with the same value.
    const idOf = (tables: Tables, name: string) =>
      Number(tables.profiles.find((p) => p.name === name)?.id)
    const moved = new Map([
      [idOf(before, 'Me'), idOf(after, 'Me')],
      [idOf(before, 'Partner'), idOf(after, 'Partner')],
    ])
    const settingsAfter = new Map(after.settings.map((r) => [String(r.key), r.value]))
    for (const row of before.settings) {
      const key = String(row.key).replace(
        /:(\d+)$/,
        (_m, id: string) => `:${String(moved.get(Number(id)))}`
      )
      expect(settingsAfter.get(key), key).toEqual(row.value)
    }
    const added = after.settings
      .filter((r) => !before.settings.some((b) => b.key === r.key) && !/:\d+$/.test(String(r.key)))
      .map((r) => String(r.key))
      .sort()
    expect(added).toEqual(['__backup_v3_extensions__', 'language', 'theme'])

    // The keyed entry still there keeps its key, so a resend of it lands once; the deleted one's
    // tombstone is not carried.
    expect(after.transactions.map((t) => t.client_key).filter(Boolean)).toEqual([KEPT_KEY])
    expect(before.clientKeyTombstones.map((t) => t.client_key)).toEqual([DELETED_KEY])
    // Each receipt holds the bytes that were backed up.
    expect(after.receipts.map((r) => r.file_data)).toEqual(before.receipts.map((r) => r.file_data))
  })

  // Known bug, pinned: a restore keeps the file's settings rows in the backup extensions, and the
  // next backup sends those rows for the settings this browser keeps itself (theme, language,
  // currency, primary_currency), as they were at the restore. The file's `settings` holds the
  // values as they are now, but the Worker's restore reads the rows (worker/src/backup.ts), so a
  // move to an account gets the base currency of the earlier restore. It predates v6 (v5.17.6
  // idb.ts exportData has the same branch). Remove `.fails` in the change that fixes it.
  it.fails('a backup taken after a restore carries the settings as they are now', async () => {
    await emptyBrowser()
    const db = await getDB()
    await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01' })
    const me: ContractApi = apiFor(1, () => me)
    expect((await me.put('/api/settings', { currency: 'EUR', theme: 'dark' })).status).toBe(200)
    const first = (await me.unscoped.get('/api/export')).body as ExportData
    await new IndexedDBAdapter().importData(JSON.parse(JSON.stringify(first)))
    const [profile] = (await (await getDB()).getAll('profiles')) as Row[]
    const back = apiFor(Number(profile.id), () => back)
    expect((await back.put('/api/settings', { currency: 'USD', theme: 'light' })).status).toBe(200)

    const second = (await back.unscoped.get('/api/export')).body as ExportData
    expect(second.settings).toMatchObject({ currency: 'USD', theme: 'light' })
    const rowsOf = (key: string) =>
      (second.settingsRows ?? []).filter((r) => r.key === key).map((r) => r.value)
    // Fails today: both read EUR and dark, the values at the restore.
    expect(rowsOf('currency')).toEqual(['USD'])
    expect(rowsOf('theme')).toEqual(['light'])
  })
})
