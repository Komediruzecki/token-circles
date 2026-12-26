/**
 * People Ledger handlers ("Who owes whom" per person) — IndexedDB-backed parity
 * with worker/src/routes/people.ts.
 */
import { NOT_FOUND } from '../../../../../shared/notFound.messages'
import { checkForgive, planForgive } from '../../../../../shared/peopleForgive'
import {
  checkPersonCreate,
  checkPersonEdit,
  computePeopleLoansNetWorthMany,
  computePeopleSummary,
  computePersonRowLedger,
  forgivenPersonIdOf,
  householdTransferLegsForProfile,
  isLoanRole,
  PERSON_MESSAGES,
  PERSON_NOTE_MAX,
  personNameKey,
  personNameTaken,
} from '../../../../../shared/peopleLedger'
import { refusalOf } from '../../../../../shared/refusal'
import { localTransactionDefaults } from '../../validation'
import { ensureBaseCurrency } from '../baseCurrency'
import { getDB, PEOPLE_STORE } from '../idb'
import { recalcGoalsByCategory } from './goals'
import {
  adapter,
  createProfileId,
  idParam,
  json,
  notFound,
  profileGone,
  refuse,
  writeProfileIdFromHeaders,
} from './helpers'
import { normalizeTransaction } from './normalize'
import type {
  HouseholdTransferLegForPerson,
  PeopleListSummary,
  PeopleLoansNetWorth,
  PersonLedgerInputRow,
  PersonRecord,
} from '../../../../../shared/peopleLedger'

function toLedgerInputRow(
  row: Record<string, any>,
  catNames: ReadonlyMap<number, string>,
  acctNames: ReadonlyMap<number, string>
): PersonLedgerInputRow & { person_id: number | null } {
  const catId = typeof row.category_id === 'number' ? row.category_id : null
  const acctId = typeof row.account_id === 'number' ? row.account_id : null
  return {
    id: Number(row.id),
    date: String(row.date ?? ''),
    description: String(row.description ?? ''),
    type: String(row.type ?? 'expense'),
    amount: Number(row.amount) || 0,
    amount_local:
      row.amount_local !== null && row.amount_local !== undefined ? Number(row.amount_local) : null,
    currency: typeof row.currency === 'string' ? row.currency : null,
    loan_role: isLoanRole(row.loan_role) ? row.loan_role : null,
    person_id: typeof row.person_id === 'number' ? row.person_id : null,
    category_id: catId,
    category_name: catId !== null ? (catNames.get(catId) ?? null) : null,
    account_id: acctId,
    account_name: acctId !== null ? (acctNames.get(acctId) ?? null) : null,
    beneficiary: String(row.beneficiary ?? ''),
    payor: String(row.payor ?? ''),
    notes: String(row.notes ?? ''),
    transfer_group_id: typeof row.transfer_group_id === 'string' ? row.transfer_group_id : null,
    transfer_role: typeof row.transfer_role === 'string' ? row.transfer_role : null,
    forgives_person_id: forgivenPersonIdOf(row),
    source: forgivenPersonIdOf(row) !== null ? 'forgiven' : 'loan',
  }
}

/**
 * Whether a stored row counts in Who owes whom: a one-sided loan row (in a loan category, not a
 * cross-profile leg), or a forgive row, which names its person in `forgives_person_id` and sits in
 * an ordinary category. The Worker reads the same rows (worker/src/routes/people.ts).
 */
function isLedgerRow(row: Record<string, any>, loanCatIds: ReadonlySet<number>): boolean {
  if (forgivenPersonIdOf(row) !== null) return true
  return (
    typeof row.category_id === 'number' && loanCatIds.has(row.category_id) && !row.transfer_group_id
  )
}

function isCrossProfileLoanLeg(row: Record<string, any>): boolean {
  return (
    Boolean(row.transfer_group_id) &&
    (row.transfer_role === 'borrowed' || row.transfer_role === 'reimbursement') &&
    (row.type === 'expense' || row.type === 'income')
  )
}

async function loadLocalHouseholdContext(
  profileId: number,
  defaultCurrency: string,
  excludeCounterpartProfiles?: ReadonlySet<number>,
  preloaded?: { profiles: Record<string, any>[]; crossLegs: Record<string, any>[] }
): Promise<{
  profileNames: Map<number, string>
  householdLegs: HouseholdTransferLegForPerson[]
}> {
  let profiles: Record<string, any>[]
  let crossLegs: Record<string, any>[]
  if (preloaded) {
    profiles = preloaded.profiles
    crossLegs = preloaded.crossLegs
  } else {
    const db = await getDB()
    const [allProfiles, allTxns] = await Promise.all([
      db.getAll('profiles'),
      db.getAll('transactions'),
    ])
    profiles = allProfiles as Record<string, any>[]
    crossLegs = (allTxns as Record<string, any>[]).filter(isCrossProfileLoanLeg)
  }
  const profileNames = new Map(profiles.map((p) => [Number(p.id), String(p.name)]))
  const allLegs = householdTransferLegsForProfile(
    profileId,
    crossLegs as never,
    profileNames,
    defaultCurrency
  )
  const householdLegs = excludeCounterpartProfiles
    ? allLegs.filter((l) => !excludeCounterpartProfiles.has(l.counterpart_profile_id))
    : allLegs
  return { profileNames, householdLegs }
}

/** Full People Ledger summary for one profile (shared by GET /api/people and Dashboard). */
export async function loadLocalPeopleSummary(
  profileId: number,
  opts?: { excludeCounterpartProfiles?: ReadonlySet<number> }
): Promise<PeopleListSummary> {
  const db = await getDB()
  const defaultCurrency = await ensureBaseCurrency(undefined, false)
  const [people, cats, accts, profiles] = await Promise.all([
    db.getAllFromIndex(PEOPLE_STORE, 'by_profile', profileId) as Promise<PersonRecord[]>,
    db.getAllFromIndex('categories', 'by_profile', profileId),
    db.getAllFromIndex('accounts', 'by_profile', profileId),
    db.getAll('profiles'),
  ])

  const loanCatIds = new Set(cats.filter((c) => Boolean(c.holds_loans)).map((c) => Number(c.id)))
  const catNames = new Map(cats.map((c) => [Number(c.id), String(c.name)]))
  const acctNames = new Map(accts.map((a) => [Number(a.id), String(a.name)]))

  // Avoid scanning all transactions across every profile when there is only one profile,
  // and never scan the transactions store twice (by_profile + getAll).
  let profileTxns: Record<string, any>[]
  let crossLegs: Record<string, any>[]
  if (profiles.length <= 1) {
    // A profile with no loan category can still hold forgive rows, which name a person: with no
    // person and no loan category there is nothing to read.
    profileTxns =
      loanCatIds.size > 0 || people.length > 0
        ? ((await db.getAllFromIndex('transactions', 'by_profile', profileId)) as Record<
            string,
            any
          >[])
        : []
    crossLegs = []
  } else {
    const allTxns = (await db.getAll('transactions')) as Record<string, any>[]
    profileTxns = allTxns.filter((t) => Number(t.profile_id) === profileId)
    crossLegs = allTxns.filter(isCrossProfileLoanLeg)
  }

  const hh = await loadLocalHouseholdContext(
    profileId,
    defaultCurrency,
    opts?.excludeCounterpartProfiles,
    { profiles: profiles as Record<string, any>[], crossLegs }
  )

  const loanRows = profileTxns
    .filter((t) => isLedgerRow(t, loanCatIds))
    .map((t) => toLedgerInputRow(t, catNames, acctNames))

  return computePeopleSummary({
    people,
    loanRows,
    householdLegs: hh.householdLegs,
    profileNames: hh.profileNames,
    defaultCurrency,
  })
}

/**
 * Aggregate open people-ledger balances across one or more profiles for Dashboard / Net Worth.
 *
 * Uses already-loaded transactions/categories when provided and short-circuits before touching
 * IndexedDB's transactions store when no loan category or cross-profile loan leg exists, so
 * large multi-profile demo workspaces never trigger redundant full-store scans on Dashboard load.
 */
export async function computeLocalPeopleLoansNetWorth(
  profileIds: readonly number[],
  preloaded?: {
    txns?: readonly Record<string, any>[]
    cats?: readonly Record<string, any>[]
  }
): Promise<PeopleLoansNetWorth | undefined> {
  if (profileIds.length === 0) return undefined
  const db = await getDB()
  const selectedSet = new Set(profileIds)

  const cats = (preloaded?.cats ? [...preloaded.cats] : await db.getAll('categories')) as Record<
    string,
    any
  >[]
  const loanCatIdsByProfile = new Map<number, Set<number>>()
  const catNamesByProfile = new Map<number, Map<number, string>>()
  let hasAnyLoanCategory = false
  for (const c of cats) {
    const pid = Number(c.profile_id)
    if (!selectedSet.has(pid)) continue
    let names = catNamesByProfile.get(pid)
    if (!names) {
      names = new Map()
      catNamesByProfile.set(pid, names)
    }
    names.set(Number(c.id), String(c.name))
    if (c.holds_loans) {
      hasAnyLoanCategory = true
      let ids = loanCatIdsByProfile.get(pid)
      if (!ids) {
        ids = new Set()
        loanCatIdsByProfile.set(pid, ids)
      }
      ids.add(Number(c.id))
    }
  }

  const preloadedTxns = preloaded?.txns
  const hasPreloadedCrossLeg = preloadedTxns
    ? preloadedTxns.some((t) => selectedSet.has(Number(t.profile_id)) && isCrossProfileLoanLeg(t))
    : false

  if (
    !hasAnyLoanCategory &&
    preloadedTxns &&
    !hasPreloadedCrossLeg &&
    !preloadedTxns.some((t) => selectedSet.has(Number(t.profile_id)) && forgivenPersonIdOf(t))
  ) {
    return undefined
  }

  const defaultCurrency = await ensureBaseCurrency(undefined, false)
  const [allPeople, profiles, allAccts] = await Promise.all([
    db.getAll(PEOPLE_STORE) as Promise<PersonRecord[]>,
    db.getAll('profiles') as Promise<Record<string, any>[]>,
    db.getAll('accounts') as Promise<Record<string, any>[]>,
  ])

  const needsCrossProfileScan = profiles.length > 1 && (hasPreloadedCrossLeg || !preloadedTxns)
  let allTxnsForCross: Record<string, any>[] | null = null
  if (needsCrossProfileScan) {
    allTxnsForCross = (await db.getAll('transactions')) as Record<string, any>[]
  }

  const crossLegs = allTxnsForCross ? allTxnsForCross.filter(isCrossProfileLoanLeg) : []
  const profileNames = new Map(profiles.map((p) => [Number(p.id), String(p.name)]))
  const excludeCounterpart = profileIds.length > 1 ? selectedSet : undefined

  const summaries: PeopleListSummary[] = []
  for (const pid of profileIds) {
    const people = allPeople.filter((p) => p.profile_id === pid)
    const loanCatIds = loanCatIdsByProfile.get(pid) ?? new Set<number>()
    const catNames = catNamesByProfile.get(pid) ?? new Map<number, string>()
    const acctNames = new Map(
      allAccts
        .filter((a) => Number(a.profile_id) === pid)
        .map((a) => [Number(a.id), String(a.name)])
    )

    const sourceTxns = preloadedTxns
      ? preloadedTxns.filter((t) => Number(t.profile_id) === pid)
      : allTxnsForCross
        ? allTxnsForCross.filter((t) => Number(t.profile_id) === pid)
        : ((await db.getAllFromIndex('transactions', 'by_profile', pid)) as Record<string, any>[])

    const loanRows = sourceTxns
      .filter((t) => isLedgerRow(t, loanCatIds))
      .map((t) => toLedgerInputRow(t, catNames, acctNames))

    const allLegs =
      crossLegs.length > 0
        ? householdTransferLegsForProfile(pid, crossLegs as never, profileNames, defaultCurrency)
        : []
    const householdLegs = excludeCounterpart
      ? allLegs.filter((l) => !excludeCounterpart.has(l.counterpart_profile_id))
      : allLegs

    summaries.push(
      computePeopleSummary({
        people,
        loanRows,
        householdLegs,
        profileNames,
        defaultCurrency,
      })
    )
  }

  return computePeopleLoansNetWorthMany(summaries)
}

/**
 * Load a person's ledger rows: their one-sided loan rows, the rows that forgive what they owed, and
 * linked household legs. Used for their ledger and for chronological role assignment.
 */
export async function loadLocalPersonExistingLoanRows(
  profileId: number,
  person: PersonRecord
): Promise<PersonLedgerInputRow[]> {
  const db = await getDB()
  const defaultCurrency = await ensureBaseCurrency(undefined, false)
  const [cats, accts, txns, hh] = await Promise.all([
    db.getAllFromIndex('categories', 'by_profile', profileId),
    db.getAllFromIndex('accounts', 'by_profile', profileId),
    db.getAllFromIndex('transactions', 'by_profile', profileId),
    person.linked_profile_id !== null && person.linked_profile_id !== undefined
      ? loadLocalHouseholdContext(profileId, defaultCurrency)
      : Promise.resolve({
          profileNames: new Map<number, string>(),
          householdLegs: [] as HouseholdTransferLegForPerson[],
        }),
  ])

  const loanCatIds = new Set(cats.filter((c) => Boolean(c.holds_loans)).map((c) => Number(c.id)))
  const catNames = new Map(cats.map((c) => [Number(c.id), String(c.name)]))
  const acctNames = new Map(accts.map((a) => [Number(a.id), String(a.name)]))

  const combined: PersonLedgerInputRow[] = (txns as Record<string, any>[])
    .filter((t) => {
      const forgiven = forgivenPersonIdOf(t)
      if (forgiven !== null) return forgiven === person.id
      return t.person_id === person.id && isLedgerRow(t, loanCatIds)
    })
    .map((t) => toLedgerInputRow(t, catNames, acctNames))

  if (person.linked_profile_id !== null && person.linked_profile_id !== undefined) {
    for (const leg of hh.householdLegs) {
      if (leg.counterpart_profile_id !== person.linked_profile_id) continue
      combined.push({
        ...leg,
        category_name:
          leg.category_id !== null && leg.category_id !== undefined
            ? (catNames.get(leg.category_id) ?? null)
            : null,
        account_name:
          leg.account_id !== null && leg.account_id !== undefined
            ? (acctNames.get(leg.account_id) ?? null)
            : null,
        loan_role: null,
        source: 'household_transfer',
      })
    }
  }
  return combined
}

/** Find an existing person in `profileId` by `name_key`, or create one if absent. */
export async function findOrCreateLocalPerson(
  profileId: number,
  rawName: string
): Promise<PersonRecord | { errorResponse: Response }> {
  const checked = checkPersonCreate({ name: rawName })
  if (!checked.ok) return { errorResponse: refuse(checked.fields) }
  const db = await getDB()
  const key = personNameKey(checked.value.name)
  const existing = (
    (await db.getAllFromIndex(PEOPLE_STORE, 'by_profile', profileId)) as PersonRecord[]
  ).find((p) => p.name_key === key)
  if (existing) return existing

  const now = new Date().toISOString()
  const record = {
    profile_id: profileId,
    name: checked.value.name,
    name_key: key,
    note: '',
    linked_profile_id: null,
    created_at: now,
    updated_at: now,
  }
  const id = Number(await db.add(PEOPLE_STORE, record as never))
  return { ...record, id }
}

async function validateLocalLinkedProfile(
  profileId: number,
  linkedProfileId: number | null,
  excludePersonId?: number
): Promise<Response | null> {
  if (linkedProfileId === null) return null
  if (linkedProfileId === profileId) {
    return refuse({ linked_profile_id: PERSON_MESSAGES.linkedProfile })
  }
  const db = await getDB()
  const target = await db.get('profiles', linkedProfileId)
  if (!target) {
    return refuse({ linked_profile_id: PERSON_MESSAGES.linkedProfile })
  }
  const allPeople = (await db.getAllFromIndex(
    PEOPLE_STORE,
    'by_profile',
    profileId
  )) as PersonRecord[]
  const clash = allPeople.find(
    (p) => p.linked_profile_id === linkedProfileId && p.id !== excludePersonId
  )
  if (clash) {
    return json(refusalOf({ linked_profile_id: PERSON_MESSAGES.linkedProfileTaken }), 409)
  }
  return null
}

// ── GET /api/people ───────────────────────────────────────────────────────────
export async function peopleList(headers?: HeadersInit): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const summary = await loadLocalPeopleSummary(pid)
  return json(summary)
}

// ── POST /api/people ──────────────────────────────────────────────────────────
export async function peopleCreate(body: unknown, headers?: HeadersInit): Promise<Response> {
  const checked = checkPersonCreate(body)
  if (!checked.ok) return refuse(checked.fields)
  // The profile the request names, as the Worker files it: one this browser no longer has is
  // refused, where writeProfileIdFromHeaders would have filed the person on the active profile.
  const pid = await createProfileId(headers)
  if (pid === null) return profileGone()
  const db = await getDB()
  const key = personNameKey(checked.value.name)

  const existing = (
    (await db.getAllFromIndex(PEOPLE_STORE, 'by_profile', pid)) as PersonRecord[]
  ).find((p) => p.name_key === key)
  if (existing) {
    return json(refusalOf(personNameTaken(existing.name)), 409)
  }

  const linkErr = await validateLocalLinkedProfile(pid, checked.value.linked_profile_id)
  if (linkErr) return linkErr

  const now = new Date().toISOString()
  const record = {
    profile_id: pid,
    name: checked.value.name,
    name_key: key,
    note: checked.value.note,
    linked_profile_id: checked.value.linked_profile_id,
    created_at: now,
    updated_at: now,
  }
  const id = Number(await db.add(PEOPLE_STORE, record as never))
  return json({ ...record, id }, 201)
}

// ── GET /api/people/unnamed/rows ──────────────────────────────────────────────
export async function peopleUnnamedRows(headers?: HeadersInit): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const db = await getDB()
  const defaultCurrency = await ensureBaseCurrency(undefined, false)
  const [cats, accts, txns] = await Promise.all([
    db.getAllFromIndex('categories', 'by_profile', pid),
    db.getAllFromIndex('accounts', 'by_profile', pid),
    db.getAllFromIndex('transactions', 'by_profile', pid),
  ])
  const loanCatIds = new Set(cats.filter((c) => Boolean(c.holds_loans)).map((c) => Number(c.id)))
  const catNames = new Map(cats.map((c) => [Number(c.id), String(c.name)]))
  const acctNames = new Map(accts.map((a) => [Number(a.id), String(a.name)]))

  const unnamed = (txns as Record<string, any>[])
    .filter(
      (t) =>
        typeof t.category_id === 'number' &&
        loanCatIds.has(t.category_id) &&
        (t.person_id === null || t.person_id === undefined) &&
        forgivenPersonIdOf(t) === null &&
        !t.transfer_group_id
    )
    .map((t) => toLedgerInputRow(t, catNames, acctNames))

  const ledger = computePersonRowLedger(unnamed, PERSON_MESSAGES.notNamed, defaultCurrency)
  return json({
    rows: ledger.rows,
    balances: ledger.balances,
    count: ledger.rows.length,
    last_date: ledger.last_date,
  })
}

// ── GET /api/people/:id/rows ──────────────────────────────────────────────────
export async function peopleGetRows(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const personId = idParam(params)
  if (!Number.isInteger(personId) || personId <= 0) return notFound('person')

  const db = await getDB()
  const person = (await db.get(PEOPLE_STORE, personId)) as PersonRecord | undefined
  if (!person || person.profile_id !== pid) return notFound('person')

  const defaultCurrency = await ensureBaseCurrency(undefined, false)
  const combined = await loadLocalPersonExistingLoanRows(pid, person)
  const linkedProfile =
    person.linked_profile_id !== null && person.linked_profile_id !== undefined
      ? await db.get('profiles', person.linked_profile_id)
      : null
  const ledger = computePersonRowLedger(combined, person.name, defaultCurrency)

  return json({
    person: {
      ...person,
      linked_profile_name: linkedProfile ? String(linkedProfile.name) : null,
    },
    rows: ledger.rows,
    balances: ledger.balances,
    last_date: ledger.last_date,
    flag_count: ledger.flag_count,
  })
}

// ── PUT /api/people/:id ───────────────────────────────────────────────────────
export async function peopleUpdate(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const personId = idParam(params)
  if (!Number.isInteger(personId) || personId <= 0) return notFound('person')

  const db = await getDB()
  const existing = (await db.get(PEOPLE_STORE, personId)) as PersonRecord | undefined
  if (!existing || existing.profile_id !== pid) return notFound('person')

  const checked = checkPersonEdit(body, existing)
  if (!checked.ok) return refuse(checked.fields)
  const patch = checked.value

  if (patch.name !== undefined) {
    const newKey = personNameKey(patch.name)
    const allPeople = (await db.getAllFromIndex(PEOPLE_STORE, 'by_profile', pid)) as PersonRecord[]
    const clash = allPeople.find((p) => p.name_key === newKey && p.id !== personId)
    if (clash) {
      return json(refusalOf(personNameTaken(clash.name)), 409)
    }
  }

  if (patch.linked_profile_id !== undefined) {
    const linkErr = await validateLocalLinkedProfile(pid, patch.linked_profile_id, personId)
    if (linkErr) return linkErr
  }

  const updated: PersonRecord = {
    ...existing,
    ...(patch.name !== undefined ? { name: patch.name, name_key: personNameKey(patch.name) } : {}),
    ...(patch.note !== undefined ? { note: patch.note } : {}),
    ...(patch.linked_profile_id !== undefined
      ? { linked_profile_id: patch.linked_profile_id }
      : {}),
    updated_at: new Date().toISOString(),
  }
  await db.put(PEOPLE_STORE, updated as never)
  return json({ ok: true, person: updated })
}

// ── DELETE /api/people/:id ────────────────────────────────────────────────────
export async function peopleDelete(
  params: Record<string, string>,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const personId = idParam(params)
  if (!Number.isInteger(personId) || personId <= 0) return notFound('person')

  const db = await getDB()
  const existing = (await db.get(PEOPLE_STORE, personId)) as PersonRecord | undefined
  if (!existing || existing.profile_id !== pid) return notFound('person')

  const txns = await db.getAllFromIndex('transactions', 'by_profile', pid)
  // A forgive row names the person too: deleting them would leave it forgiving no one.
  const inUse = (txns as Record<string, any>[]).some(
    (t) => t.person_id === personId || forgivenPersonIdOf(t) === personId
  )
  if (inUse) {
    return json({ error: PERSON_MESSAGES.inUse }, 409)
  }

  await db.delete(PEOPLE_STORE, personId)
  return json({ ok: true })
}

// ── POST /api/people/:id/merge ────────────────────────────────────────────────
export async function peopleMerge(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const sourceId = idParam(params)
  if (!Number.isInteger(sourceId) || sourceId <= 0) return notFound('person')

  const rec =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {}
  const rawTarget = rec.into_person_id
  const intoId =
    typeof rawTarget === 'number'
      ? rawTarget
      : typeof rawTarget === 'string' && rawTarget.trim()
        ? Number(rawTarget.trim())
        : NaN
  if (!Number.isInteger(intoId) || intoId <= 0) {
    return refuse({ into_person_id: PERSON_MESSAGES.mergeTarget })
  }
  if (intoId === sourceId) {
    return refuse({ into_person_id: PERSON_MESSAGES.mergeSame })
  }

  const db = await getDB()
  const tx = db.transaction([PEOPLE_STORE, 'transactions'], 'readwrite')
  const peopleStore = tx.objectStore(PEOPLE_STORE)
  const txStore = tx.objectStore('transactions')

  const source = (await peopleStore.get(sourceId)) as PersonRecord | undefined
  if (!source || source.profile_id !== pid) {
    tx.abort()
    return notFound('person')
  }
  const target = (await peopleStore.get(intoId)) as PersonRecord | undefined
  if (!target || target.profile_id !== pid) {
    tx.abort()
    return json({ error: NOT_FOUND.targetPerson }, 404)
  }

  const now = new Date().toISOString()
  const profileTxns = (await txStore.index('by_profile').getAll(pid)) as Record<string, any>[]
  let mergedRows = 0
  for (const row of profileTxns) {
    // Forgive rows follow their person, as loan rows do.
    const movesPerson = row.person_id === sourceId
    const movesForgive = forgivenPersonIdOf(row) === sourceId
    if (movesPerson || movesForgive) {
      await txStore.put({
        ...row,
        ...(movesPerson ? { person_id: intoId } : {}),
        ...(movesForgive ? { forgives_person_id: intoId } : {}),
        updated_at: now,
      } as never)
      mergedRows += 1
    }
  }

  let mergedNote = target.note ?? ''
  const sourceNote = (source.note ?? '').trim()
  if (sourceNote) {
    if (!mergedNote.trim()) {
      mergedNote = sourceNote
    } else if (mergedNote.trim() !== sourceNote) {
      const joined = `${mergedNote.trim()}\n${sourceNote}`
      if (joined.length <= PERSON_NOTE_MAX) mergedNote = joined
    }
  }
  const mergedLinked = target.linked_profile_id ?? source.linked_profile_id ?? null

  if (mergedNote !== (target.note ?? '') || mergedLinked !== (target.linked_profile_id ?? null)) {
    await peopleStore.put({
      ...target,
      note: mergedNote,
      linked_profile_id: mergedLinked,
      updated_at: now,
    } as never)
  }
  await peopleStore.delete(sourceId)
  await tx.done

  return json({ ok: true, merged_rows: mergedRows, into_person_id: intoId })
}

// ── POST /api/people/:id/forgive ──────────────────────────────────────────────
/**
 * "Forgive the rest", as the Worker does it (shared/peopleForgive.ts): what the person owes you in
 * one currency becomes spending in a category you pick, on no account, naming the person in
 * `forgives_person_id`. Deleting the row opens the loan again.
 */
export async function peopleForgive(
  params: Record<string, string>,
  body: unknown,
  headers?: HeadersInit
): Promise<Response> {
  const pid = await writeProfileIdFromHeaders(headers)
  const personId = idParam(params)
  if (!Number.isInteger(personId) || personId <= 0) return notFound('person')

  const db = await getDB()
  const person = (await db.get(PEOPLE_STORE, personId)) as PersonRecord | undefined
  if (!person || person.profile_id !== pid) return notFound('person')

  const baseCurrency = await ensureBaseCurrency(undefined, false)
  const [rows, cats] = await Promise.all([
    loadLocalPersonExistingLoanRows(pid, person),
    db.getAllFromIndex('categories', 'by_profile', pid) as Promise<Record<string, any>[]>,
  ])
  const ledger = computePersonRowLedger(rows, person.name, baseCurrency)
  const byId = new Map(cats.map((c) => [Number(c.id), c]))
  const checked = checkForgive(body, {
    today: localTransactionDefaults().today,
    balances: ledger.balances,
    categoryOf: (id) => {
      const cat = byId.get(id)
      return cat ? { id, type: String(cat.type), holds_loans: cat.holds_loans } : null
    },
  })
  if (!checked.ok) return refuse(checked.fields)

  const now = new Date().toISOString()
  const row = {
    ...planForgive({ input: checked.value, person, baseCurrency }),
    profile_id: pid,
    reconciled: 0,
    created_at: now,
    updated_at: now,
  }
  // No account, so no balance moves: the money left an account when it was lent.
  const id = await adapter.createTransaction(
    row as unknown as Parameters<typeof adapter.createTransaction>[0]
  )
  await recalcGoalsByCategory(row.category_id)

  const after = computePersonRowLedger(
    await loadLocalPersonExistingLoanRows(pid, person),
    person.name,
    baseCurrency
  )
  return json(
    {
      transaction: normalizeTransaction({ id, ...row }),
      person_id: personId,
      balances: after.balances,
    },
    201
  )
}
