/**
 * Balance anchors (L3), IndexedDB-backed, with the Worker's routes, rules and words
 * (worker/src/anchors.ts, shared/balanceAnchors.ts): GET, POST, PUT and DELETE
 * /api/accounts/:id/anchors, POST .../accept, POST /api/accounts/:id/opening and
 * GET /api/balance-checks.
 *
 * Every change to an account's anchors works its stored balance out again in the same IndexedDB
 * transaction: an anchor is the base the balance counts from. A row moves only the accounts of
 * its own profile, as local-first has always moved them.
 */
import {
  acceptedAgreement,
  ANCHOR_MESSAGES,
  anchorReport,
  anchorsInOrder,
  anchorViews,
  checkAnchorEdit,
  checkAnchorList,
  checkOpening,
  planAnchorEdit,
  planAnchorSave,
  planOpening,
} from '../../../../../shared/balanceAnchors'
import { compareText } from '../../../../../shared/i18n/format'
import { NOT_FOUND } from '../../../../../shared/notFound.messages'
import { ANCHORS_STORE, localComputedBalance, localEffects } from '../anchorStore'
import { getDB } from '../idb'
import { adapter, json, refuse } from './helpers'
import type {
  AnchorAccount,
  AnchorInput,
  AnchorView,
  RowEffect,
  StoredAnchor,
} from '../../../../../shared/balanceAnchors'
import type { FieldErrors } from '../../../../../shared/refusal'
import type { StoredRow } from '../anchorStore'

type Row = Record<string, any>

interface Stores {
  objectStore(name: string): {
    get(key: IDBValidKey): Promise<any>
    put(value: unknown): Promise<IDBValidKey>
    add(value: unknown): Promise<IDBValidKey>
    delete(key: IDBValidKey): Promise<void>
    index(name: string): { getAll(query?: IDBValidKey): Promise<any[]> }
  }
}

const accountNotFound = () => json({ error: NOT_FOUND.account }, 404)
const anchorNotFound = () => json({ error: ANCHOR_MESSAGES.notFound }, 404)

function refusal(fields: FieldErrors): Response {
  return refuse(fields)
}

/** The account in the active profile `pid`, or null. */
async function accountIn(stores: Stores, accountId: number, pid: number): Promise<Row | null> {
  const account = (await stores.objectStore('accounts').get(accountId)) as Row | undefined
  if (!account || account.profile_id !== pid) return null
  return account
}

/** The active profile, read before a transaction opens so nothing else is awaited inside it. */
function profileId(): Promise<number> {
  return adapter.getCurrentProfileId()
}

/** An account's anchors (oldest first) and how its own profile's rows move it. */
async function ledgerIn(
  stores: Stores,
  account: Row
): Promise<{ anchors: StoredAnchor[]; rows: StoredRow[]; effects: RowEffect[] }> {
  const anchors = anchorsInOrder(
    (await stores
      .objectStore(ANCHORS_STORE)
      .index('by_account')
      .getAll(account.id)) as StoredAnchor[]
  )
  const rows = (await stores
    .objectStore('transactions')
    .index('by_profile')
    .getAll(account.profile_id)) as StoredRow[]
  const effects = rows.flatMap(localEffects).filter((e) => e.accountId === account.id)
  return { anchors, rows, effects }
}

const STORES = ['accounts', 'transactions', ANCHORS_STORE]

function dryRunOf(body: unknown, query?: URLSearchParams): boolean {
  const flag = query?.get('dryRun')
  if (flag === '1' || flag === 'true') return true
  const value = body !== null && typeof body === 'object' ? (body as Row).dryRun : false
  return value === true || value === 'true' || value === 1
}

export async function anchorsList(params: Record<string, string>): Promise<Response> {
  const db = await getDB()
  const pid = await profileId()
  const tx = db.transaction(STORES, 'readonly') as unknown as Stores & { done: Promise<void> }
  const account = await accountIn(tx, Number(params.p1), pid)
  if (!account) return accountNotFound()
  const { anchors, effects } = await ledgerIn(tx, account)
  return json(anchorReport(account as AnchorAccount, anchors, effects))
}

/**
 * Saves `inputs` on the account, or with `dryRun` answers what saving them would do. The opening
 * anchor is written first when the account has none yet (planAnchorSave).
 */
export async function saveLocalAnchors(
  accountId: number,
  inputs: readonly AnchorInput[],
  dryRun: boolean
): Promise<Response> {
  const db = await getDB()
  const pid = await profileId()
  const tx = db.transaction(STORES, dryRun ? 'readonly' : 'readwrite') as unknown as Stores & {
    done: Promise<void>
  }
  const account = await accountIn(tx, accountId, pid)
  if (!account) return accountNotFound()
  const { anchors, rows, effects } = await ledgerIn(tx, account)
  const now = new Date().toISOString()
  const plan = planAnchorSave(account as AnchorAccount, anchors, inputs, effects, now)
  if (dryRun) {
    const views = new Map(
      anchorViews(account as AnchorAccount, plan.anchors, effects).map((v) => [v.id, v])
    )
    return json({
      dry_run: true,
      account_id: account.id,
      balance: plan.balance,
      opening: plan.opening,
      anchors: plan.saves.map((save) => ({
        ...views.get(save.id),
        replaces: save.replaces ? save.replaces.id : null,
      })),
    })
  }
  const store = tx.objectStore(ANCHORS_STORE)
  const currency = typeof account.currency === 'string' ? account.currency : ''
  const ids = new Map<number, number>()
  for (const anchor of plan.anchors) {
    if (anchor.id > 0 && !plan.saves.some((save) => save.id === anchor.id)) continue
    const record: Row = {
      profile_id: account.profile_id,
      account_id: account.id,
      as_of_date: anchor.as_of_date,
      balance: anchor.balance,
      currency: anchor.currency || currency,
      source: anchor.source,
      holds: anchor.holds ?? null,
      note: anchor.note ?? '',
      drift_at_save: anchor.drift_at_save ?? null,
      rows_at_save: anchor.rows_at_save ?? null,
      rows_from: anchor.rows_from ?? null,
      accepted_at: null,
      created_at: anchor.created_at ?? now,
      updated_at: now,
    }
    if (anchor.id > 0) {
      await store.put({ ...record, id: anchor.id })
      ids.set(anchor.id, anchor.id)
    } else {
      ids.set(anchor.id, (await store.add(record)) as number)
    }
  }
  const after = anchorsInOrder(
    (await store.index('by_account').getAll(account.id)) as StoredAnchor[]
  )
  await tx
    .objectStore('accounts')
    .put({ ...account, balance: localComputedBalance(account as never, after, rows) })
  await tx.done
  const report = anchorReport(account as AnchorAccount, after, effects)
  const saved = new Set(plan.saves.map((save) => ids.get(save.id)))
  const openingId = plan.anchors.find((a) => a.id < 0 && a.source === 'migrated')?.id
  return json(
    {
      account_id: account.id,
      balance: report.balance,
      opening:
        openingId === undefined
          ? null
          : (report.anchors.find((a) => a.id === ids.get(openingId)) ?? null),
      anchors: report.anchors.filter((a) => saved.has(a.id)),
    },
    201
  )
}

export async function anchorsAdd(
  params: Record<string, string>,
  body: unknown,
  query?: URLSearchParams
): Promise<Response> {
  const checked = checkAnchorList(body)
  if (!checked.ok) return refusal(checked.fields)
  return saveLocalAnchors(Number(params.p1), checked.value, dryRunOf(body, query))
}

async function viewAfter(account: Row, anchorId: number): Promise<Response> {
  const db = await getDB()
  const tx = db.transaction(STORES, 'readonly') as unknown as Stores
  const fresh = (await tx.objectStore('accounts').get(account.id)) as Row
  const { anchors, effects } = await ledgerIn(tx, fresh)
  const report = anchorReport(fresh as AnchorAccount, anchors, effects)
  const view = report.anchors.find((a) => a.id === anchorId)
  if (!view) return anchorNotFound()
  return json({ ...view, account_balance: report.balance })
}

export async function anchorsEdit(
  params: Record<string, string>,
  body: unknown
): Promise<Response> {
  const checked = checkAnchorEdit(body)
  if (!checked.ok) return refusal(checked.fields)
  const db = await getDB()
  const pid = await profileId()
  const tx = db.transaction(STORES, 'readwrite') as unknown as Stores & { done: Promise<void> }
  const account = await accountIn(tx, Number(params.p1), pid)
  if (!account) return accountNotFound()
  const { anchors, rows, effects } = await ledgerIn(tx, account)
  const anchor = anchors.find((a) => a.id === Number(params.p2))
  if (!anchor) return anchorNotFound()
  const edit = checked.value
  if (
    edit.as_of_date !== undefined &&
    anchors.some((a) => a.id !== anchor.id && a.as_of_date === edit.as_of_date)
  ) {
    return refusal({ as_of_date: ANCHOR_MESSAGES.dayTaken })
  }
  const next = planAnchorEdit(anchors, anchor, edit, effects, new Date().toISOString())
  await tx.objectStore(ANCHORS_STORE).put(next)
  const after = anchorsInOrder(anchors.map((a) => (a.id === anchor.id ? next : a)))
  await tx
    .objectStore('accounts')
    .put({ ...account, balance: localComputedBalance(account as never, after, rows) })
  await tx.done
  return viewAfter(account, anchor.id)
}

export async function anchorsDelete(params: Record<string, string>): Promise<Response> {
  const db = await getDB()
  const pid = await profileId()
  const tx = db.transaction(STORES, 'readwrite') as unknown as Stores & { done: Promise<void> }
  const account = await accountIn(tx, Number(params.p1), pid)
  if (!account) return accountNotFound()
  const { anchors, rows } = await ledgerIn(tx, account)
  const anchor = anchors.find((a) => a.id === Number(params.p2))
  if (!anchor) return anchorNotFound()
  await tx.objectStore(ANCHORS_STORE).delete(anchor.id)
  const balance = localComputedBalance(
    account as never,
    anchors.filter((a) => a.id !== anchor.id),
    rows
  )
  await tx.objectStore('accounts').put({ ...account, balance })
  await tx.done
  return json({ ok: true, account_balance: balance })
}

/**
 * Accepting records the drift the anchor agrees with (its drift now) and the rows it agrees with
 * now (acceptedAgreement), so an import holds rows at it again. Accepting it again records them
 * again; it stays accepted from the first time. As on the Worker.
 */
export async function anchorsAccept(params: Record<string, string>): Promise<Response> {
  const db = await getDB()
  const pid = await profileId()
  const tx = db.transaction(STORES, 'readwrite') as unknown as Stores & { done: Promise<void> }
  const account = await accountIn(tx, Number(params.p1), pid)
  if (!account) return accountNotFound()
  const anchor = (await tx.objectStore(ANCHORS_STORE).get(Number(params.p2))) as
    StoredAnchor | undefined
  if (!anchor || anchor.account_id !== account.id) return anchorNotFound()
  if (anchor.source === 'migrated') return refusal({ anchor: ANCHOR_MESSAGES.migrated })
  const { anchors, effects } = await ledgerIn(tx, account)
  await tx.objectStore(ANCHORS_STORE).put({
    ...anchor,
    ...acceptedAgreement(anchors, anchor.id, effects),
    accepted_at: anchor.accepted_at || new Date().toISOString(),
  })
  await tx.done
  return viewAfter(account, anchor.id)
}

/**
 * POST /api/accounts/:id/opening: the day an account that has checks and no opening opened, with
 * its balance that day or on a later one up to its first check (planOpening). The opening anchor
 * is written, the first check records the drift and rows it has from it, and the account's
 * starting balance and date become the opening's. As on the Worker.
 */
export async function anchorsOpening(
  params: Record<string, string>,
  body: unknown
): Promise<Response> {
  const checked = checkOpening(body)
  if (!checked.ok) return refusal(checked.fields)
  const db = await getDB()
  const pid = await profileId()
  const tx = db.transaction(STORES, 'readwrite') as unknown as Stores & { done: Promise<void> }
  const account = await accountIn(tx, Number(params.p1), pid)
  if (!account) return accountNotFound()
  const { anchors, rows, effects } = await ledgerIn(tx, account)
  const now = new Date().toISOString()
  const planned = planOpening(account as AnchorAccount, anchors, checked.value, effects, now)
  if (!planned.ok) return refusal(planned.fields)
  const { opening, first, starting } = planned.plan
  const store = tx.objectStore(ANCHORS_STORE)
  const openingId = (await store.add({
    profile_id: account.profile_id,
    account_id: account.id,
    as_of_date: opening.as_of_date,
    balance: opening.balance,
    currency: typeof account.currency === 'string' ? account.currency : '',
    source: 'migrated',
    holds: null,
    note: '',
    drift_at_save: null,
    rows_at_save: null,
    rows_from: null,
    accepted_at: null,
    created_at: now,
    updated_at: now,
  })) as number
  await store.put(first)
  const after = anchorsInOrder(
    (await store.index('by_account').getAll(account.id)) as StoredAnchor[]
  )
  const next = { ...account, ...starting }
  await tx
    .objectStore('accounts')
    .put({ ...next, balance: localComputedBalance(next as never, after, rows) })
  await tx.done
  const report = anchorReport(next as AnchorAccount, after, effects)
  return json(
    {
      account_id: account.id,
      balance: report.balance,
      works_back_from: report.works_back_from,
      opening: report.anchors.find((a) => a.id === openingId) ?? null,
      anchors: report.anchors.filter((a) => a.id === first.id),
    },
    201
  )
}

export async function balanceChecks(): Promise<Response> {
  const db = await getDB()
  const pid = await profileId()
  const tx = db.transaction(STORES, 'readonly') as unknown as Stores
  const accounts = (
    (await tx.objectStore('accounts').index('by_profile').getAll(pid)) as Row[]
  ).sort((a, b) => compareText(String(a.name), String(b.name)))
  const checks: Array<AnchorView & { account_name: string }> = []
  for (const account of accounts) {
    const { anchors, effects } = await ledgerIn(tx, account)
    if (anchors.length === 0) continue
    for (const view of anchorViews(account as AnchorAccount, anchors, effects)) {
      if (view.flagged) checks.push({ ...view, account_name: String(account.name) })
    }
  }
  checks.sort((a, b) =>
    a.as_of_date < b.as_of_date ? 1 : a.as_of_date > b.as_of_date ? -1 : b.id - a.id
  )
  return json({ checks })
}
