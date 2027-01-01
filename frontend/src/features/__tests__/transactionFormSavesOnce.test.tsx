/**
 * The full Transactions form saves an entry once, and never says a part saved when it did not.
 *
 * Review of #894 (A1, A2): the form sent its create with no client_key. When its answer never came,
 * the person was told to try again, and Save again stored a second row: nothing could tell the two
 * sends apart. Now the form sends a key with every create and keeps it across its retries until it
 * closes, and the Worker answers a key it holds with the row it stored (migration 0059, modelled
 * here). And a receipt that did not upload only went to the console while the toast said the
 * transaction was saved: now the toast says the receipt did not upload and what to do. The
 * reconciled mark is sent as a state, not a flip, and its failure is said too.
 *
 * Round 3 (R3-1, R3-2): the key is bound to the body it was first sent with, as the Worker binds it
 * (shared/bodyFingerprint.ts). A Save with an edited amount after a lost answer is refused there
 * with the stored row's id, and the form puts the values on screen on that row and says so. And a
 * create whose answer breaks after it was saved is sent again once with its key, so the reconciled
 * mark lands on the stored row; with no id at all, the toast says what did not save.
 *
 * The real typed client and apiFetch run against an invented Worker. Every value is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bodyFingerprint } from '../../../../shared/bodyFingerprint'
import { give, openedOf, type } from '../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setOrbitAddFailed } from '../../core/orbitAdd'
import { setPeriod } from '../../core/periodStore'
import { removeToast, toasts } from '../../core/toastStore'
import { urlOf } from './dashboardFixtures'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** What the invented Worker stored, by key, as migration 0059 keeps one row per key. */
let stored: Array<Record<string, unknown>> = []
/** The bodies of every create, in the order they arrived. */
let creates: Array<Record<string, unknown>> = []
/** Whether the next create's answer is lost on the way back (the row is stored all the same). */
let loseNextAnswer = false
let receiptFails = false
let reconcileFails = false
let reconcileBodies: unknown[] = []
/** How many create answers arrive saved with a body that breaks. */
let breakBodies = 0
/** Whether the line breaks before the next edit's answer (the row has its values all the same). */
let breakNextEdit = false
type Step = 'drop' | Promise<unknown>
/** Scripted outcomes for POST /api/transactions and PUT /api/transactions/:id, when set. */
let postSteps: Step[] = []
let putSteps: Step[] = []
/** The edits the form sent, by row id. */
let updates: Array<{ id: number; body: Record<string, unknown> }> = []
/** Keys whose row was deleted since, on another device: the Worker's tombstones (migration 0064). */
let deletedKeys = new Set<string>()
/** The rows the list shows, for the tests that open one. */
let listed: Array<Record<string, unknown>> = []
/** What POST /api/people waits for before it answers, when set. */
let personStep: Promise<unknown> | null = null

/** Delete the stored row of `key`, as another device does, leaving its tombstone. */
function deleteElsewhere(key: string): void {
  stored = stored.filter((row) => row.client_key !== key)
  deletedKeys.add(key)
}

function rowFor(body: Record<string, unknown>, id: number): Record<string, unknown> {
  return {
    beneficiary: '',
    payor: '',
    amount_local: null,
    exchange_rate: 1,
    notes: '',
    created_at: '2026-12-18T10:00:00Z',
    updated_at: '2026-12-18T10:00:00Z',
    profile_id: 1,
    reconciled: 0,
    ...body,
    id,
  }
}

async function worker(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = urlOf(input)
  const method = (init?.method ?? 'GET').toUpperCase()
  if (url.pathname === '/api/transactions' && method === 'POST') {
    const step = postSteps.shift()
    const body = JSON.parse(init?.body as string) as Record<string, unknown>
    creates.push(body)
    const key = body.client_key
    if (typeof key === 'string' && deletedKeys.has(key)) {
      return json(
        {
          error: "This entry was saved once and deleted since, so it won't be added again.",
          code: 'client_key_deleted',
        },
        410
      )
    }
    const held = key ? stored.find((row) => row.client_key === key) : undefined
    const reused = held && held.fingerprint !== bodyFingerprint(body)
    const row = held ?? {
      ...rowFor(body, 100 + stored.length + 1),
      fingerprint: bodyFingerprint(body),
    }
    if (!held) stored.push(row)
    if (step && typeof step === 'object') await step
    if (step === 'drop') throw new TypeError('Failed to fetch')
    // A key is bound to the body it was first sent with (migration 0061).
    if (reused) {
      return json(
        { error: 'This entry is in your account already.', code: 'client_key_reused', id: held.id },
        422
      )
    }
    if (loseNextAnswer) {
      loseNextAnswer = false
      return new Promise<Response>(() => {})
    }
    if (breakBodies > 0) {
      breakBodies -= 1
      return new Response('{"id": ', {
        status: held ? 200 : 201,
        headers: { 'content-type': 'application/json' },
      })
    }
    return json(row, held ? 200 : 201)
  }
  if (url.pathname === '/api/transactions' && listed.length > 0) {
    return json({ rows: listed, total: listed.length })
  }
  const edit = /^\/api\/transactions\/(\d+)$/.exec(url.pathname)
  if (edit && method === 'PUT') {
    const step = putSteps.shift()
    const id = Number(edit[1])
    const body = JSON.parse(init?.body as string) as Record<string, unknown>
    updates.push({ id, body })
    const row = stored.find((r) => r.id === id)
    if (row) Object.assign(row, body)
    if (step && typeof step === 'object') await step
    if (step === 'drop') throw new TypeError('Failed to fetch')
    if (breakNextEdit) {
      breakNextEdit = false
      throw new TypeError('Failed to fetch')
    }
    return json({ ...row })
  }
  if (url.pathname === '/api/people' && method === 'POST') {
    const body = JSON.parse(init?.body as string) as { name: string }
    if (personStep) await personStep
    return json({ id: 7, name: body.name, note: '', linked_profile_id: null }, 201)
  }
  if (url.pathname === '/api/people') return json({ people: [] })
  if (url.pathname === '/api/receipts/upload') {
    return receiptFails ? json({ error: 'Storage unavailable' }, 503) : json({ id: 9 }, 201)
  }
  if (/^\/api\/transactions\/\d+\/reconcile$/.test(url.pathname)) {
    reconcileBodies.push(init?.body ? (JSON.parse(init.body as string) as unknown) : null)
    return reconcileFails ? json({ error: 'Busy' }, 503) : json({ reconciled: 1 })
  }
  if (url.pathname === '/api/categories') {
    return json([
      {
        id: 11,
        name: 'Groceries',
        type: 'expense',
        color: '#22c55e',
        icon: '',
        parent_id: null,
        tax_deductible: 0,
        created_at: '2026-01-01T00:00:00Z',
        profile_id: 1,
      },
      {
        id: 12,
        name: 'Lent',
        type: 'expense',
        color: '#64748b',
        icon: '',
        parent_id: null,
        tax_deductible: 0,
        holds_loans: 1,
        created_at: '2026-01-01T00:00:00Z',
        profile_id: 1,
      },
    ])
  }
  if (url.pathname === '/api/accounts') {
    return json([
      { id: 31, name: 'Main', type: 'giro', profile_id: 1, currency: 'EUR', balance: 0 },
    ])
  }
  return json([])
}

const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  for (let i = 0; i < 6; i++) await flush()
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../transactionsRedesign/TransactionsRedesign')
}, 120_000)

beforeEach(async () => {
  stored = []
  creates = []
  loseNextAnswer = false
  breakNextEdit = false
  postSteps = []
  putSteps = []
  receiptFails = false
  reconcileFails = false
  reconcileBodies = []
  breakBodies = 0
  updates = []
  deletedKeys = new Set()
  personStep = null
  listed = []
  __resetDataVersionsForTest()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1]')
  setProfiles([{ id: 1, name: 'Sample' }] as never)
  setCurrentProfile({ id: 1, name: 'Sample' } as never)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  vi.stubGlobal('fetch', vi.fn(worker))
  const fetchModule = await import('../../core/apiFetch')
  fetchModule.__setRequestDeadlinesForTest(80)
  setPage('transactions')
  setPeriod({ mode: 'range', year: 2026, preset: 'all' })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(async () => {
  dispose?.()
  dispose = undefined
  host.remove()
  ;(await import('../../core/apiFetch')).__setRequestDeadlinesForTest(null)
  vi.unstubAllGlobals()
  localStorage.clear()
  setOrbitAddFailed(false)
  for (const t of toasts()) removeToast(t.id)
})

async function mountPage() {
  setOrbitAddFailed(true)
  const { default: TransactionsRedesign } =
    await import('../transactionsRedesign/TransactionsRedesign')
  dispose = render(() => <TransactionsRedesign />, host)
  await settle()
}

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

const typeInto = (testId: string, text: string) => {
  type(byTestId(testId)!, text)
}

async function openAndFill(description: string) {
  byTestId('add-transaction-btn')!.click()
  await settle()
  typeInto('tx-description', description)
  typeInto('tx-amount', '12.50')
  give(byTestId('tx-category')!, '11')
  await settle()
}

async function save() {
  byTestId('tx-save-btn')!.click()
  await vi.waitFor(() => {
    expect(byTestId('tx-save-btn')?.getAttribute('aria-disabled')).not.toBe('true')
  })
  await settle()
}

const formIsOpen = () => byTestId('tx-modal') !== null
const messages = () => toasts().map((t) => t.message)

describe('a create whose answer never came', () => {
  it('lands once when the person saves again: the second send carries the same key', async () => {
    await mountPage()
    await openAndFill('Sample corner shop')

    loseNextAnswer = true
    await save()
    // The first send is stored, its answer lost: the form says it may have gone through.
    expect(formIsOpen()).toBe(true)
    expect(host.textContent).toContain("Token Circles hasn't confirmed this change.")

    await save()
    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(false)
    })
    expect(creates).toHaveLength(2)
    expect(creates[0]?.client_key).toEqual(expect.any(String))
    expect(creates[1]?.client_key).toBe(creates[0]?.client_key)
    expect(stored).toHaveLength(1)
  })

  it('gets a new key the next time the form opens', async () => {
    await mountPage()
    await openAndFill('Sample bakery')
    await save()
    await openAndFill('Sample market')
    await save()
    expect(creates).toHaveLength(2)
    expect(creates[1]?.client_key).not.toBe(creates[0]?.client_key)
    expect(stored).toHaveLength(2)
  })
})

describe('a create that saved while its receipt did not', () => {
  it('says the receipt did not upload and what to do, and not that all of it saved', async () => {
    receiptFails = true
    await mountPage()
    await openAndFill('Sample pharmacy')
    byTestId('line-add-receipt')!.click()
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File([new Uint8Array(8)], 'sample-receipt.jpg', { type: 'image/jpeg' })],
    })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    await save()

    await vi.waitFor(() => {
      expect(messages()).toContain(
        "Transaction saved, but its receipt didn't upload. Open the transaction and add the receipt again."
      )
    })
    expect(messages().some((m) => m.startsWith('Transaction added') || m === 'Saved')).toBe(false)
  })
})

describe('the reconciled mark', () => {
  it('is sent as the state asked for, and its failure is said', async () => {
    reconcileFails = true
    await mountPage()
    await openAndFill('Sample garage')
    // A new entry has no line for it: its button under the line says it is reconciled.
    byTestId('line-add-reconciled')!.click()
    expect(byTestId('tx-reconciled-switch')!.getAttribute('aria-checked')).toBe('true')
    await settle()
    await save()

    await vi.waitFor(() => {
      expect(reconcileBodies).toEqual([{ reconciled: true }])
    })
    await vi.waitFor(() => {
      expect(messages()).toContain(
        "Transaction saved, but its reconciled mark didn't save. Open the transaction and try again."
      )
    })
  })
})

describe('a Save with an edited amount after an answer that never came', () => {
  it('puts the new amount on the row the first Save stored, once, and says so', async () => {
    await mountPage()
    await openAndFill('Sample corner shop')

    loseNextAnswer = true
    await save()
    expect(host.textContent).toContain("Token Circles hasn't confirmed this change.")

    typeInto('tx-amount', '15.75')
    await settle()
    await save()
    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(false)
    })
    expect(creates).toHaveLength(2)
    expect(creates[1]?.client_key).toBe(creates[0]?.client_key)
    expect(stored).toHaveLength(1)
    expect(stored[0]?.amount).toBe(15.75)
    expect(updates.map((u) => u.id)).toEqual([stored[0]?.id])
    expect(messages()).toContain(
      'Saved. Your first Save had already gone through, so it now has these details.'
    )
  })
})

// The third is the first send again, word for word, so the Worker answers it with the row it has. The
// form took that for saved, with the second Save's amount on the row.
describe("a third Save with the first one's values, neither of them answered", () => {
  /** 12.50 and then 15.75, both stored, and no answer to either. */
  const twoUnanswered = async () => {
    await mountPage()
    await openAndFill('Sample corner shop')
    loseNextAnswer = true
    await save()
    typeInto('tx-amount', '15.75')
    await settle()
    breakNextEdit = true
    await save()
    expect(formIsOpen()).toBe(true)
    expect(stored.map((row) => row.amount)).toEqual([15.75])
  }

  it("puts the first one's values back on the stored row, and says so", async () => {
    await twoUnanswered()
    typeInto('tx-amount', '12.50')
    await settle()
    await save()
    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(false)
    })
    expect(stored.map((row) => row.amount)).toEqual([12.5])
    expect(messages()).toContain(
      'Saved. Your first Save had already gone through, so it now has these details.'
    )
  })

  it("leaves the row alone when a form opened after it saves the first one's values", async () => {
    await twoUnanswered()
    byTestId('tx-cancel-btn')!.click()
    await settle()
    await openAndFill('Sample corner shop')
    await save()
    expect(stored.map((row) => row.amount)).toEqual([15.75, 12.5])
    expect(updates).toHaveLength(1)
  })
})

// Finding 1: an in-flight Save from a cancelled form must never write its landed row onto a later
// form or clear that later form's client key.
describe('another entry added while an earlier Save is still out', () => {
  const gate = () => {
    let open!: () => void
    const wait = new Promise<void>((r) => (open = r))
    return { wait, open }
  }
  const amounts = () => stored.map((row) => [row.description, row.amount])
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

  /** The second Save waits for its 422; its form is cancelled and another entry typed meanwhile. */
  const secondSaveStillOut = async () => {
    const fetchModule = await import('../../core/apiFetch')
    fetchModule.__setRequestDeadlinesForTest(20_000)
    await mountPage()
    await openAndFill('First shop')
    postSteps = ['drop']
    await save()
    typeInto('tx-amount', '15.75')
    await settle()
    const post = gate()
    postSteps = [post.wait]
    byTestId('tx-save-btn')!.click()
    await settle()
    byTestId('tx-cancel-btn')!.click()
    await settle()
    await openAndFill('Second shop')
    typeInto('tx-amount', '99')
    await settle()
    return post
  }

  it('leaves the new entry alone while the cancelled Save edit is on the way', async () => {
    const post = await secondSaveStillOut()
    const put = gate()
    putSteps = [put.wait]
    post.open()
    await pause(120)
    byTestId('tx-save-btn')!.click()
    await pause(150)
    put.open()
    await pause(150)
    expect(amounts()).toEqual([
      ['First shop', 15.75],
      ['Second shop', 99],
    ])
  })

  it('leaves the new entry alone when the cancelled Save edit gets no answer', async () => {
    const post = await secondSaveStillOut()
    putSteps = ['drop']
    post.open()
    await pause(120)
    byTestId('tx-save-btn')!.click()
    await pause(150)
    expect(amounts()).toEqual([
      ['First shop', 15.75],
      ['Second shop', 99],
    ])
  })

  it('keeps the new form key when an older cancelled Save finishes after the new one got no answer', async () => {
    const fetchModule = await import('../../core/apiFetch')
    fetchModule.__setRequestDeadlinesForTest(20_000)
    await mountPage()
    await openAndFill('First shop')
    const firstPost = gate()
    postSteps = [firstPost.wait]
    byTestId('tx-save-btn')!.click()
    await settle()

    // Cancel while First shop is still out, open Second shop, and lose Second shop's first answer.
    byTestId('tx-cancel-btn')!.click()
    await settle()
    await openAndFill('Second shop')
    typeInto('tx-amount', '99')
    await settle()
    postSteps = ['drop']
    await save()
    expect(formIsOpen()).toBe(true)

    // Now First shop's older Save lands: it must not clear Second shop's client key.
    firstPost.open()
    await pause(120)

    // Retrying Second shop must replay its existing row rather than storing a duplicate.
    await save()
    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(false)
    })
    expect(amounts()).toEqual([
      ['First shop', 12.5],
      ['Second shop', 99],
    ])
  })
})

// A Save that makes a new person first is still waiting for that person when its form is
// cancelled: the create it sends after that belongs to its own form, never to the next one.
describe('an entry with a new person, cancelled while the person is being made', () => {
  it("keeps the next form's key: both entries are stored, each with its own values", async () => {
    const fetchModule = await import('../../core/apiFetch')
    fetchModule.__setRequestDeadlinesForTest(20_000)
    await mountPage()
    byTestId('add-transaction-btn')!.click()
    await settle()
    typeInto('tx-description', 'First shop')
    typeInto('tx-amount', '20')
    give(byTestId('tx-category')!, '12')
    await settle()
    openedOf(byTestId('tx-person')!)
    byTestId('tx-person-new')!.click()
    type(byTestId('tx-person-new-name')!, 'Example Person')
    byTestId('tx-person-new-save')!.click()
    await settle()

    let personMade!: () => void
    personStep = new Promise<void>((r) => (personMade = r))
    byTestId('tx-save-btn')!.click()
    await settle()
    byTestId('tx-cancel-btn')!.click()
    await settle()
    await openAndFill('Second shop')
    typeInto('tx-amount', '99')
    await settle()

    // The person arrives; the cancelled Save's create is stored, and its answer is lost.
    postSteps = ['drop']
    personMade()
    await vi.waitFor(() => {
      expect(creates).toHaveLength(1)
    })
    await new Promise((r) => setTimeout(r, 120))

    await save()
    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(false)
    })
    expect(stored.map((row) => [row.description, row.amount])).toEqual([
      ['First shop', 20],
      ['Second shop', 99],
    ])
    expect(creates[1].client_key).not.toBe(creates[0].client_key)
  })

  it("doesn't count as a Save of the next entry opened", async () => {
    const fetchModule = await import('../../core/apiFetch')
    fetchModule.__setRequestDeadlinesForTest(20_000)
    listed = ['First shop', 'Second shop'].map((description, i) =>
      rowFor(
        {
          description,
          type: 'expense',
          amount: 20,
          amount_local: 20,
          currency: 'EUR',
          date: '2026-12-18',
          category_id: 12,
          category_name: 'Lent',
          account_id: 31,
        },
        201 + i
      )
    )
    stored = [...listed]
    await mountPage()
    const openRow = async (name: string) => {
      ;[...host.querySelectorAll<HTMLElement>('[data-test-id="transactions-row-name"]')]
        .find((button) => button.textContent?.trim() === name)!
        .click()
      await settle()
    }
    await openRow('First shop')
    openedOf(byTestId('tx-person')!)
    byTestId('tx-person-new')!.click()
    type(byTestId('tx-person-new-name')!, 'Example Person')
    byTestId('tx-person-new-save')!.click()
    await settle()
    let personMade!: () => void
    personStep = new Promise<void>((r) => (personMade = r))
    byTestId('tx-save-btn')!.click()
    await settle()
    byTestId('tx-cancel-btn')!.click()
    await settle()

    await openRow('Second shop')
    typeInto('tx-description', 'Second shop, renamed')
    await settle()
    personMade()
    await vi.waitFor(() => {
      expect(updates.map((u) => u.id)).toEqual([201])
    })
    await save()
    expect(updates.map((u) => u.id)).toEqual([201, 202])
    // A row sent before is sent with what it counts as named in full; this one wasn't.
    expect(updates[1].body).not.toHaveProperty('keepsLocalAmount')
  })
})

describe('a create whose answer breaks after it was saved', () => {
  it('is sent again once with its key, and the reconciled mark lands on the stored row', async () => {
    breakBodies = 1
    await mountPage()
    await openAndFill('Sample garage')
    // A new entry has no line for it: its button under the line says it is reconciled.
    byTestId('line-add-reconciled')!.click()
    expect(byTestId('tx-reconciled-switch')!.getAttribute('aria-checked')).toBe('true')
    await settle()
    await save()

    await vi.waitFor(() => {
      expect(reconcileBodies).toEqual([{ reconciled: true }])
    })
    expect(creates).toHaveLength(2)
    expect(creates[1]).toEqual(creates[0])
    expect(stored).toHaveLength(1)
    expect(messages().some((m) => m.startsWith('Transaction saved, but'))).toBe(false)
  })

  it('says the reconciled mark did not save when the second answer breaks too', async () => {
    breakBodies = 2
    await mountPage()
    await openAndFill('Sample garage')
    // A new entry has no line for it: its button under the line says it is reconciled.
    byTestId('line-add-reconciled')!.click()
    expect(byTestId('tx-reconciled-switch')!.getAttribute('aria-checked')).toBe('true')
    await settle()
    await save()

    await vi.waitFor(() => {
      expect(messages()).toContain(
        "Transaction saved, but its reconciled mark didn't save. Open the transaction and try again."
      )
    })
    expect(reconcileBodies).toEqual([])
    expect(stored).toHaveLength(1)
  })
})

describe('a waiting entry fixed here after its first send had landed', () => {
  it('puts the fixed values on the row that send stored, and says so', async () => {
    const key = '5e7c2a91-3b8d-4f60-9a14-c2d8e0b6f375'
    stored.push({
      ...rowFor(
        {
          description: 'Sample corner shop',
          amount: 12.5,
          category_id: 11,
          account_id: 31,
          type: 'expense',
          date: '2026-12-18',
          client_key: key,
        },
        101
      ),
      // The first send's body, which the fix differs from.
      fingerprint: 'the body of the first send',
    })
    const { leaveTransactionDraft } = await import('../../core/transactionDraft')
    leaveTransactionDraft({
      type: 'expense',
      amount: '15.75',
      categoryId: 11,
      accountId: 31,
      date: '2026-12-18',
      note: 'Sample corner shop',
      profileId: 1,
      clientKey: key,
    })
    await mountPage()
    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(true)
    })
    await save()

    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(false)
    })
    expect(creates.map((c) => c.client_key)).toEqual([key])
    expect(stored).toHaveLength(1)
    expect(stored[0]?.amount).toBe(15.75)
    expect(updates.map((u) => u.id)).toEqual([101])
    expect(messages()).toContain(
      'Saved. Your first Save had already gone through, so it now has these details.'
    )
  })
})

// Round 2 of #900: the key's first Save landed, its answer was lost, and the row was deleted on
// another device before this Save. The Worker refuses the key with 410 (migration 0064). The form
// says so, drops the key, and the next Save adds the entry as a new one, under a new key.
/** What the form says then (TransactionsRedesign.tsx SAVED_THEN_DELETED). */
const SAVED_THEN_DELETED =
  'This entry was saved, then deleted, maybe on another device. Press Save to add it again as a new entry.'

describe('a Save whose first send landed and was deleted on another device since', () => {
  it('says so, and the next Save adds it as a new entry with a new key', async () => {
    await mountPage()
    await openAndFill('Sample corner shop')
    loseNextAnswer = true
    await save()
    expect(stored).toHaveLength(1)
    const firstKey = creates[0]?.client_key as string
    deleteElsewhere(firstKey)

    await save()
    expect(formIsOpen()).toBe(true)
    expect(host.textContent).toContain(SAVED_THEN_DELETED)
    expect(stored).toEqual([])

    await save()
    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(false)
    })
    expect(creates).toHaveLength(3)
    expect(creates[1]?.client_key).toBe(firstKey)
    expect(creates[2]?.client_key).toEqual(expect.any(String))
    expect(creates[2]?.client_key).not.toBe(firstKey)
    expect(stored).toHaveLength(1)
    expect(stored[0]?.client_key).toBe(creates[2]?.client_key)
  })

  it('drops the waiting entry it was fixing, and the next Save adds it under a new key', async () => {
    const key = '7a1d3e52-8c4b-4f09-b6e2-1d9c5a0f8e34'
    deleteElsewhere(key)
    const queue = await import('../../core/entryQueue')
    queue.setEntryQueueOwner('account-1')
    localStorage.setItem(
      `tc-entry-queue:account-1:${key}`,
      JSON.stringify({
        key,
        body: { description: 'Sample corner shop', amount: 12.5, type: 'expense' },
        profileId: 1,
        madeAt: 1,
        refused: 'Choose one of your categories from the list.',
      })
    )
    queue.refreshWaitingEntries()
    const { leaveTransactionDraft } = await import('../../core/transactionDraft')
    leaveTransactionDraft({
      type: 'expense',
      amount: '12.50',
      categoryId: 11,
      accountId: 31,
      date: '2026-12-18',
      note: 'Sample corner shop',
      profileId: 1,
      clientKey: key,
    })
    await mountPage()
    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(true)
    })

    await save()
    expect(formIsOpen()).toBe(true)
    expect(host.textContent).toContain(SAVED_THEN_DELETED)
    await vi.waitFor(() => {
      expect(localStorage.getItem(`tc-entry-queue:account-1:${key}`)).toBeNull()
    })
    // The notice the queue gives an entry deleted since (core/entrySender.ts deletedWords).
    await vi.waitFor(() => {
      expect(messages()).toContain(
        "An entry that was waiting had already been saved, then deleted, maybe on another device. It won't be added again."
      )
    })

    await save()
    await vi.waitFor(() => {
      expect(formIsOpen()).toBe(false)
    })
    expect(creates.map((c) => c.client_key === key)).toEqual([true, false])
    expect(stored).toHaveLength(1)
    queue.__resetEntryQueueForTest()
  })
})
