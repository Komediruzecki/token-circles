/**
 * With two profiles selected, the Dashboard's Upcoming card and the Bills page list both profiles'
 * bills, and a change to a bill goes to the profile that owns it. Saving another profile's bill
 * used to answer 404 "Bill not found": the app sent it as the active profile.
 *
 * Both profiles hold a "Sample Water Bill" of 61.50, so each row says whose it is, and a change to
 * one never touches the other. Run against the real local-first router on fake-indexeddb: the
 * requests are the ones the app sends, and the stores are read back to prove where they landed.
 * Every name and amount is invented.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROFILE_GONE_REFUSAL } from '../../../../shared/householdAccess'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { confirmRequests, resolveConfirm } from '../../core/confirmStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { setPeriod } from '../../core/periodStore'
import { getDB, IndexedDBAdapter } from '../../core/storage/idb'
import { startTabSync, stopTabSync } from '../../core/tabSync'
import { removeToast, toasts } from '../../core/toastStore'
import { defaultPeriod, localToday } from '../../utils/period'
import type * as ApiModule from '../../core/api'
import type { TabChannelFactory } from '../../core/tabSync'
import type { Profile } from '../../types/models'

vi.mock('../../core/guidance', () => ({ useGuidance: () => () => null, takeAnswers: vi.fn() }))

const ROBIN = { id: 1, name: 'Robin Sample', created_at: '2026-01-01T00:00:00.000Z' }
const SAM = { id: 2, name: 'Sam Sample', created_at: '2026-01-01T00:00:00.000Z' }
/** Each profile's account, category and Water bill. */
const OWN: Record<number, { account: number; category: number; bill: number }> = {
  1: { account: 41, category: 31, bill: 51 },
  2: { account: 42, category: 32, bill: 52 },
}
const ROBINS = OWN[1]!
const SAMS = OWN[2]!

let client: typeof ApiModule
let host: HTMLDivElement
let dispose: (() => void) | undefined

/** The day `days` after today, YYYY-MM-DD. */
function dayAhead(days: number): string {
  const [y, m, d] = localToday().split('-').map(Number)
  const date = new Date(y!, m! - 1, d! + days)
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${mm}-${dd}`
}

beforeAll(async () => {
  client = await import('../../core/api')
  await import('../../core/storage/localApiRouter')
  await import('../dashboardRedesign/DashboardRedesign')
  await import('../billsRedesign/BillsRedesign')
  await import('../dashboardRedesign/SubscriptionsView')
}, 120_000)

beforeEach(async () => {
  __resetDataVersionsForTest()
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', '[1,2]')
  localStorage.setItem('localCurrency', 'EUR')
  localStorage.setItem('dashboard_focus', 'overview')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', ROBIN)
  await db.add('profiles', SAM)
  await db.put('settings', { key: 'currency', value: 'EUR' })
  for (const profile of [ROBIN.id, SAM.id]) {
    const own = OWN[profile]!
    await db.add('categories', {
      id: own.category,
      profile_id: profile,
      name: 'Sample Utilities',
      type: 'expense',
      color: '#f97316',
      icon: 'tag',
    } as never)
    await db.add('accounts', {
      id: own.account,
      profile_id: profile,
      name: 'Sample Current',
      type: 'checking',
      balance: 1000,
      currency: 'EUR',
      created_at: '2026-01-01T00:00:00.000Z',
    } as never)
    await db.add('bills', {
      id: own.bill,
      profile_id: profile,
      name: 'Sample Water Bill',
      amount: 61.5,
      due_date: dayAhead(5),
      day_of_month: null,
      frequency: 'monthly',
      category_id: own.category,
      account_id: own.account,
      notes: '',
      type: 'bill',
      autopay: 0,
      last_paid_date: null,
      next_due_date: null,
      recurring: 1,
      is_active: 1,
      created_at: '2026-01-01T00:00:00.000Z',
    } as never)
  }
  setProfiles([ROBIN, SAM] as unknown as Profile[])
  setCurrentProfile(ROBIN as unknown as Profile)
  for (const toast of toasts()) removeToast(toast.id)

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
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  )
  setPeriod(defaultPeriod())
  host = document.createElement('div')
  document.body.appendChild(host)
}, 30_000)

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  stopTabSync()
  setProfiles([])
  setCurrentProfile(null)
  localStorage.clear()
  history.replaceState(null, '', '#')
  vi.unstubAllGlobals()
})

interface StoredBill {
  profile_id: number
  amount: number
  last_paid_date: string | null
}

async function storedBill(id: number): Promise<StoredBill | undefined> {
  return (await getDB()).get('bills', id) as Promise<StoredBill | undefined>
}

/** Robin's bill exactly as seeded. */
async function expectRobinsBillUntouched(): Promise<void> {
  expect(await storedBill(ROBINS.bill)).toMatchObject({
    profile_id: ROBIN.id,
    amount: 61.5,
    last_paid_date: null,
  })
}

/** The rows of a list, by the profile its owner badge names. */
function rowOf(rows: readonly HTMLElement[], profile: number): HTMLElement | undefined {
  return rows.find(
    (r) =>
      r.querySelector<HTMLElement>('[data-test-id="row-owner"]')?.dataset.profileId ===
      String(profile)
  )
}

/** The name a badge shows, without its initials disc (hidden from screen readers too). */
const badgeName = (badge: Element | null | undefined) =>
  badge?.lastElementChild?.textContent?.trim()
const ownerName = (row: HTMLElement | undefined) =>
  badgeName(row?.querySelector('[data-test-id="row-owner"]'))

// The Dashboard's Upcoming card.

const upcoming = () =>
  [...host.querySelectorAll<HTMLElement>('section')].find(
    (s) => s.querySelector('h2')?.textContent?.trim() === 'Upcoming'
  ) ?? null
const upcomingRows = () => [
  ...(upcoming()?.querySelectorAll<HTMLElement>('[data-test-id="dashboard-upcoming-row"]') ?? []),
]
const editor = () => document.querySelector<HTMLElement>('[data-test-id="bill-modal"]')
const field = (id: string) =>
  editor()?.querySelector<HTMLInputElement>(`[data-test-id="${id}"]`) ?? null

async function mountDashboard(): Promise<void> {
  setPage('dashboard')
  history.replaceState(null, '', '#dashboard')
  const { default: Dashboard } = await import('../dashboardRedesign/DashboardRedesign')
  dispose = render(() => <Dashboard />, host)
  await vi.waitFor(
    () => {
      expect(upcomingRows()).toHaveLength(2)
    },
    { timeout: 10_000 }
  )
}

async function openSamsBillFromUpcoming(): Promise<void> {
  rowOf(upcomingRows(), SAM.id)!.click()
  await vi.waitFor(() => {
    expect(editor()).not.toBeNull()
  })
}

function typeAmount(value: string): void {
  const amount = field('bill-form-amount')!
  amount.value = value
  amount.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

// The Bills page.

const billRows = () => [...host.querySelectorAll<HTMLElement>('[data-test-id="recurring-row"]')]
const drawer = () => host.querySelector<HTMLElement>('[data-test-id="recurring-detail-drawer"]')

async function mountBills(): Promise<void> {
  setPage('bills')
  history.replaceState(null, '', '#bills')
  const { default: Bills } = await import('../billsRedesign/BillsRedesign')
  dispose = render(() => <Bills />, host)
  await vi.waitFor(
    () => {
      expect(billRows()).toHaveLength(2)
    },
    { timeout: 10_000 }
  )
}

async function openDrawer(profile: number): Promise<void> {
  rowOf(billRows(), profile)!
    .querySelector<HTMLButtonElement>('[data-test-id="recurring-row-name"]')!
    .click()
  await vi.waitFor(() => {
    expect(drawer()).not.toBeNull()
  })
}

describe('two profiles selected: the Upcoming card', () => {
  it("says whose each bill is, and an edit to Sam's goes to Sam's profile only", async () => {
    await mountDashboard()
    expect(ownerName(rowOf(upcomingRows(), ROBIN.id))).toBe('Robin Sample')
    expect(ownerName(rowOf(upcomingRows(), SAM.id))).toBe('Sam Sample')

    await openSamsBillFromUpcoming()
    expect(badgeName(editor()?.querySelector('[data-test-id="bill-modal-owner"]'))).toBe(
      'Sam Sample'
    )
    // Sam's categories, the only ones Sam's bill can take.
    const category = field('bill-form-category') as unknown as HTMLSelectElement
    expect(category.value).toBe(String(SAMS.category))
    const offered = [...category.options].map((o) => o.value).filter((v) => v !== '')
    expect(offered).toEqual([String(SAMS.category)])

    typeAmount('72.25')
    field('bill-form-submit')!.click()
    await vi.waitFor(
      () => {
        expect(editor()).toBeNull()
        expect(rowOf(upcomingRows(), SAM.id)?.textContent).toContain('72.25')
      },
      { timeout: 10_000 }
    )
    expect(rowOf(upcomingRows(), ROBIN.id)?.textContent).toContain('61.50')
    expect(await storedBill(SAMS.bill)).toMatchObject({ profile_id: SAM.id, amount: 72.25 })
    await expectRobinsBillUntouched()
  })

  it("says why a save was refused when Sam's profile was deleted meanwhile, and changes nothing", async () => {
    await mountDashboard()
    await openSamsBillFromUpcoming()
    // Deleted from another tab while the editor is open.
    const db = await getDB()
    await db.delete('profiles', SAM.id)

    typeAmount('72.25')
    field('bill-form-submit')!.click()
    await vi.waitFor(() => {
      expect(editor()?.textContent).toContain(PROFILE_GONE_REFUSAL)
    })
    expect(await storedBill(SAMS.bill)).toMatchObject({ amount: 61.5 })
    await expectRobinsBillUntouched()
    expect(await db.getAll('bills')).toHaveLength(2)
  })

  it('says a bill deleted meanwhile is not there, and adds or changes no other', async () => {
    await mountDashboard()
    await openSamsBillFromUpcoming()
    // Sam deleted it on another device.
    await (await getDB()).delete('bills', SAMS.bill)

    typeAmount('72.25')
    field('bill-form-submit')!.click()
    await vi.waitFor(() => {
      expect(editor()?.textContent).toContain('Bill not found')
    })
    await expectRobinsBillUntouched()
    expect(await (await getDB()).getAll('bills')).toHaveLength(1)
  })
})

describe("two profiles selected: the Dashboard's bills line", () => {
  it("says whose each bill is, and a save to Sam's goes to Sam's profile only", async () => {
    setPage('dashboard')
    const { default: SubscriptionsView } = await import('../dashboardRedesign/SubscriptionsView')
    dispose = render(() => <SubscriptionsView />, host)
    const phoneRow = (bill: number) =>
      host.querySelector<HTMLElement>(`[data-test-id="subs-phone-item-bill-${bill}"]`)
    await vi.waitFor(() => {
      expect(phoneRow(ROBINS.bill)).not.toBeNull()
      expect(phoneRow(SAMS.bill)).not.toBeNull()
    })
    expect(ownerName(phoneRow(ROBINS.bill)!)).toBe('Robin Sample')
    expect(ownerName(phoneRow(SAMS.bill)!)).toBe('Sam Sample')
    // The Recurring items table says it too.
    const tableOwners = [
      ...host.querySelectorAll<HTMLElement>('[data-test-id="subs-table-row"]'),
    ].map((row) => ownerName(row))
    expect(tableOwners.sort()).toEqual(['Robin Sample', 'Sam Sample'])

    phoneRow(SAMS.bill)!.click()
    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    typeAmount('72.25')
    field('bill-form-submit')!.click()
    await vi.waitFor(() => {
      expect(editor()).toBeNull()
    })
    expect(await storedBill(SAMS.bill)).toMatchObject({ profile_id: SAM.id, amount: 72.25 })
    await expectRobinsBillUntouched()
  })
})

describe('two profiles selected: the Bills page', () => {
  it("pays Sam's bill from Sam's account, and its Undo takes it back there", async () => {
    await mountBills()
    expect(ownerName(rowOf(billRows(), ROBIN.id))).toBe('Robin Sample')
    expect(ownerName(rowOf(billRows(), SAM.id))).toBe('Sam Sample')

    host.querySelector<HTMLButtonElement>(`[data-test-id="row-mark-paid-${SAMS.bill}"]`)!.click()
    // Mark paid's sheet reads Sam's charges, finds none, and Sam imports nothing: the expense box
    // starts ticked, so Paid outside the app adds the expense in Sam's profile.
    const outside = await vi.waitFor(() => {
      const button = host.querySelector<HTMLButtonElement>('[data-test-id="mark-paid-outside"]')
      expect(button).not.toBeNull()
      return button!
    })
    expect(host.querySelector('[data-test-id="mark-paid-none"]')).not.toBeNull()
    expect(
      host.querySelector<HTMLInputElement>('[data-test-id="mark-paid-add-expense"]')?.checked
    ).toBe(true)
    outside.click()
    await vi.waitFor(async () => {
      expect((await storedBill(SAMS.bill))?.last_paid_date).toBe(localToday())
    })
    const db = await getDB()
    const paid = (await db.getAll('transactions')) as Array<Record<string, unknown>>
    expect(paid).toHaveLength(1)
    expect(paid[0]).toMatchObject({
      profile_id: SAM.id,
      account_id: SAMS.account,
      type: 'expense',
    })
    await expectRobinsBillUntouched()

    const toast = toasts().find((t) => t.message === 'Marked "Sample Water Bill" paid.')
    toast!.action!.onClick()
    await vi.waitFor(async () => {
      expect((await storedBill(SAMS.bill))?.last_paid_date).toBeNull()
    })
    expect(await db.getAll('transactions')).toEqual([])
    await expectRobinsBillUntouched()
  })

  it("reads Sam's payment in the editor, and its Mark unpaid takes it back in Sam's profile", async () => {
    // Paid earlier: a paid bill leaves Upcoming, so the Bills page opens it.
    await client.apiPost(`/api/bills/${SAMS.bill}/mark-paid`, {}, { profileId: SAM.id })
    const db = await getDB()
    expect(await db.getAll('transactions')).toHaveLength(1)
    await mountBills()
    await openDrawer(SAM.id)
    drawer()!.querySelector<HTMLButtonElement>('[data-test-id="drawer-edit-btn"]')!.click()
    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    expect(badgeName(editor()?.querySelector('[data-test-id="bill-modal-owner"]'))).toBe(
      'Sam Sample'
    )

    await vi.waitFor(() => {
      expect(field('bill-editor-mark-unpaid')).not.toBeNull()
    })
    field('bill-editor-mark-unpaid')!.click()
    await vi.waitFor(async () => {
      expect((await storedBill(SAMS.bill))?.last_paid_date).toBeNull()
    })
    expect(await db.getAll('transactions')).toEqual([])
    await expectRobinsBillUntouched()
  })

  it("adds a category from Sam's bill editor to Sam's profile, and the bill can take it", async () => {
    // A name only Robin's profile has: it is checked against Sam's names, not the active profile's.
    const db = await getDB()
    await db.add('categories', {
      id: 33,
      profile_id: ROBIN.id,
      name: 'Sample Garden',
      type: 'expense',
      color: '#22c55e',
      icon: 'tag',
    } as never)
    await mountBills()
    await openDrawer(SAM.id)
    drawer()!.querySelector<HTMLButtonElement>('[data-test-id="drawer-edit-btn"]')!.click()
    await vi.waitFor(() => {
      expect(editor()).not.toBeNull()
    })
    ;[...editor()!.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.trim() === '+ Add category')!
      .click()
    const dialog = () =>
      document.querySelector<HTMLElement>('[aria-labelledby="bill-category-modal-heading"]')
    await vi.waitFor(() => {
      expect(dialog()).not.toBeNull()
    })
    const name = dialog()!.querySelector<HTMLInputElement>('input[type="text"]')!
    name.value = 'Sample Garden'
    name.dispatchEvent(new InputEvent('input', { bubbles: true }))
    dialog()!.querySelector('form')!.requestSubmit()

    let added: { id: number; profile_id: number } | undefined
    await vi.waitFor(async () => {
      const all = (await db.getAll('categories')) as Array<{
        id: number
        profile_id: number
        name: string
      }>
      added = all.find((c) => c.name === 'Sample Garden' && c.id !== 33)
      expect(added).toBeDefined()
    })
    expect(added!.profile_id).toBe(SAM.id)
    expect(
      ((await db.getAllFromIndex('categories', 'by_profile', ROBIN.id)) as unknown[]).length
    ).toBe(2)
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })

    // Sam's bill offers it, and saves it in Sam's profile.
    const select = () => field('bill-form-category') as unknown as HTMLSelectElement | null
    await vi.waitFor(() => {
      expect([...select()!.options].map((o) => o.value)).toContain(String(added!.id))
    })
    select()!.value = String(added!.id)
    select()!.dispatchEvent(new InputEvent('input', { bubbles: true }))
    field('bill-form-submit')!.click()
    await vi.waitFor(async () => {
      expect(await db.get('bills', SAMS.bill)).toMatchObject({
        profile_id: SAM.id,
        category_id: added!.id,
      })
    })
    expect(await db.get('bills', ROBINS.bill)).toMatchObject({ category_id: ROBINS.category })
  })

  it("deletes Sam's bill from its drawer, and keeps Robin's of the same name", async () => {
    await mountBills()
    await openDrawer(SAM.id)
    expect(badgeName(drawer()?.querySelector('[data-test-id="recurring-drawer-owner"]'))).toBe(
      'Sam Sample'
    )

    drawer()!.querySelector<HTMLButtonElement>('[data-test-id="recurring-drawer-more"]')!.click()
    drawer()!.querySelector<HTMLButtonElement>('[data-test-id="drawer-delete-btn"]')!.click()
    await vi.waitFor(() => {
      expect(confirmRequests()).toHaveLength(1)
    })
    resolveConfirm(confirmRequests()[0]!.id, true)
    await vi.waitFor(() => {
      expect(billRows()).toHaveLength(1)
    })
    expect(await storedBill(SAMS.bill)).toBeUndefined()
    await expectRobinsBillUntouched()
  })
})

describe('a bill of a profile the person may not change stays read-only beside one they may', () => {
  it.each([
    ['View only', 'household_view'],
    ['Totals only', 'household_summary'],
  ])(
    '%s: no Mark paid, Edit or Delete on its row, while their own bill keeps them',
    async (_, level) => {
      const shared = { ...SAM, visibility: level, is_owner: 0, household_id: 9 }
      setProfiles([ROBIN, shared] as unknown as Profile[])

      await mountBills()
      expect(host.querySelector(`[data-test-id="row-mark-paid-${SAMS.bill}"]`)).toBeNull()
      expect(host.querySelector(`[data-test-id="row-mark-paid-${ROBINS.bill}"]`)).not.toBeNull()
      await openDrawer(SAM.id)
      for (const id of ['drawer-mark-paid-btn', 'drawer-edit-btn', 'recurring-drawer-more']) {
        expect(drawer()?.querySelector(`[data-test-id="${id}"]`), id).toBeNull()
      }
      dispose?.()

      await mountDashboard()
      const theirs = rowOf(upcomingRows(), SAM.id)!
      expect(theirs.querySelector('button')).toBeNull()
      theirs.click()
      for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
      expect(editor()).toBeNull()
      expect(rowOf(upcomingRows(), ROBIN.id)!.querySelector('button')).not.toBeNull()
    }
  )
})

describe('what other tabs and a later move to the cloud see', () => {
  it("tells the other tabs the change went to Sam's profile", async () => {
    const posted: unknown[] = []
    const channels: TabChannelFactory = () => ({
      onmessage: null,
      postMessage: (message: unknown) => {
        posted.push(message)
      },
      close: () => {},
    })
    startTabSync('local', channels)

    await client.apiPut(`/api/bills/${SAMS.bill}`, { amount: 70 }, { profileId: SAM.id })

    expect(posted).toHaveLength(1)
    expect(posted[0]).toMatchObject({ profileId: SAM.id, profileIds: [SAM.id] })
    expect((posted[0] as { tags: string[] }).tags).toContain('bills')
  })

  it("keeps the edit under Sam's profile in the export a move to the cloud sends", async () => {
    await client.apiPut(`/api/bills/${SAMS.bill}`, { amount: 70 }, { profileId: SAM.id })

    const exported = await new IndexedDBAdapter().exportData()
    const bills = (exported.bills ?? []) as Array<{
      id: number
      profile_id: number
      amount: number
    }>
    expect(bills.find((b) => b.id === SAMS.bill)).toMatchObject({ profile_id: SAM.id, amount: 70 })
    expect(bills.find((b) => b.id === ROBINS.bill)).toMatchObject({
      profile_id: ROBIN.id,
      amount: 61.5,
    })
  })
})
