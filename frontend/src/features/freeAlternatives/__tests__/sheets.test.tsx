/**
 * The free alternatives in the two sheets a subscription opens in: the drawer on Bills and the
 * editor the Dashboard opens. Run on the real pages over the local-first router, with invented
 * subscriptions. What the index says for which name is index.test.ts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCurrentProfile, setPage, setProfiles } from '../../../core/appStore'
import { __resetDataVersionsForTest, invalidateEntity } from '../../../core/dataVersions'
import { getDB } from '../../../core/storage/idb'
import { createBillEditorLauncher } from '../../billsRedesign/billEditorLauncher'
import BillsRedesign from '../../billsRedesign/BillsRedesign'

type Row = Record<string, unknown>
let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
}, 120_000)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 31, 9) })
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  setPage('bills')
  history.replaceState(null, '', '#bills')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const bill = (fields: Row) => ({
  profile_id: 1,
  amount: 11.99,
  due_date: '2027-02-10',
  frequency: 'monthly',
  type: 'subscription',
  autopay: 0,
  last_paid_date: null,
  next_due_date: null,
  recurring: 1,
  is_active: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  ...fields,
})

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const row = () => byId('free-alternatives-row')
const list = () => byId('free-alternatives-view')
const drawer = () => byId('recurring-detail-drawer')
const press = (key: string) =>
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  )

/** Bills with these rows stored, and the drawer of the first open. */
async function openOnBills(...rows: Row[]): Promise<void> {
  const db = await getDB()
  for (const fields of rows) await db.add('bills', bill(fields) as never)
  dispose = render(() => <BillsRedesign />, host)
  if (rows[0]!.is_active === 0) {
    const paused = () =>
      [...host.querySelectorAll('button')].find((b) => text(b).startsWith('Paused ('))
    await vi.waitFor(() => {
      expect(paused()).toBeDefined()
    })
    paused()!.click()
  }
  await vi.waitFor(() => {
    expect(byId('recurring-row-name')).not.toBeNull()
  })
  byId('recurring-row-name')!.click()
  await vi.waitFor(() => {
    expect(drawer()).not.toBeNull()
  })
}

/** Long enough for a row to have come if there was one: the chunk is here and has been read. */
async function settled(): Promise<void> {
  await import('../FreeAlternativesList')
  await new Promise((done) => setTimeout(done, 30))
}

async function openList(): Promise<void> {
  await vi.waitFor(() => {
    expect(row()).not.toBeNull()
  })
  row()!.focus()
  row()!.click()
  expect(list()).not.toBeNull()
}

describe('the row in a subscription’s drawer on Bills', () => {
  it('says how many there are', async () => {
    await openOnBills({ id: 5, name: 'Dropbox' })
    await vi.waitFor(() => {
      expect(text(row())).toBe('Free alternatives4')
    })
  })

  it('is not there for a name the index does not have', async () => {
    await openOnBills({ id: 5, name: 'Strong' })
    await settled()
    expect(row()).toBeNull()
  })

  it('is not there for a regular bill, whatever its name', async () => {
    await openOnBills({ id: 5, name: 'Dropbox', type: 'bill' })
    await settled()
    expect(row()).toBeNull()
  })

  it('goes twelve months after the answer was checked', async () => {
    vi.setSystemTime(new Date(2027, 11, 22, 23, 30))
    await openOnBills({ id: 5, name: 'Dropbox' })
    await vi.waitFor(() => {
      expect(row()).not.toBeNull()
    })
    dispose?.()
    vi.setSystemTime(new Date(2027, 11, 23, 0, 30))
    dispose = undefined
    await (await getDB()).clear('bills')
    await openOnBills({ id: 6, name: 'Dropbox' })
    await settled()
    expect(row()).toBeNull()
  })
})

describe('the list', () => {
  it('opens in the same sheet, labels it, and gives focus back to the row', async () => {
    await openOnBills({ id: 5, name: 'Dropbox' })
    const sheet = drawer()!.querySelector('[role="dialog"]')!
    const label = () => text(document.getElementById(sheet.getAttribute('aria-labelledby')!))
    expect(label()).toBe('Dropbox')
    await openList()
    expect(sheet.contains(list())).toBe(true)
    expect(label()).toBe('Free alternatives to Dropbox')
    expect(document.activeElement?.id).toBe(sheet.getAttribute('aria-labelledby'))
    expect(byId('drawer-edit-btn')!.closest('[hidden]')).not.toBeNull()

    byId('free-alternatives-back')!.click()
    expect(list()).toBeNull()
    expect(label()).toBe('Dropbox')
    expect(document.activeElement).toBe(row())
    expect(byId('drawer-edit-btn')!.closest('[hidden]')).toBeNull()
  })

  it('goes back on Escape, and the next Escape shuts the drawer', async () => {
    await openOnBills({ id: 5, name: 'Dropbox' })
    await openList()
    press('Escape')
    expect(list()).toBeNull()
    expect(drawer()).not.toBeNull()
    expect(document.activeElement).toBe(row())
    press('Escape')
    expect(drawer()).toBeNull()
  })

  it('shuts the drawer from its own close button', async () => {
    await openOnBills({ id: 5, name: 'Dropbox' })
    await openList()
    byId('free-alternatives-close')!.click()
    expect(drawer()).toBeNull()
  })

  it('has the verdict, the free plan and the programs in that order, the first one open', async () => {
    await openOnBills({ id: 5, name: 'Dropbox' })
    await openList()
    const order = [
      'free-alternatives-verdict',
      'free-alternatives-yearly',
      'free-alternatives-plan',
      'free-alternative-syncthing',
      'free-alternative-proton-drive',
      'free-alternative-nextcloud',
    ].map((id) => byId(id)!)
    for (let i = 1; i < order.length; i++)
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()
    expect(text(order[0]!)).toBe('Replaces it')

    const opener = (item: HTMLElement) => item.querySelector('button')!
    expect(opener(order[3]!).getAttribute('aria-expanded')).toBe('true')
    expect(opener(order[4]!).getAttribute('aria-expanded')).toBe('false')
    expect(text(order[4]!)).not.toContain('You give up')
    opener(order[4]!).click()
    expect(text(order[4]!)).toContain('You give upSpace beyond 5 GB.')
    // Each opens and shuts by itself: the first one stays.
    expect(opener(order[3]!).getAttribute('aria-expanded')).toBe('true')
  })

  it('opens its links outside the app, without a referrer, and says where they lead', async () => {
    await openOnBills({ id: 5, name: 'Dropbox' })
    await openList()
    const links = [...list()!.querySelectorAll('a')]
    expect(links.map((a) => text(a))).toEqual([
      'Dropbox, dropbox.com (website, opens in a new tab)',
      'Syncthing, syncthing.net (website, opens in a new tab)',
    ])
    for (const a of links) {
      expect(a.target).toBe('_blank')
      expect(a.rel).toBe('noopener noreferrer')
    }
  })

  it('stays open, with what was opened in it, when the bills are read again', async () => {
    await openOnBills({ id: 5, name: 'Dropbox' })
    await openList()
    const kept = byId('free-alternative-nextcloud')!
    kept.querySelector('button')!.click()
    const db = await getDB()
    await db.put('bills', bill({ id: 5, name: 'Dropbox', amount: 14.99 }) as never)
    invalidateEntity('bills')
    await vi.waitFor(() => {
      expect(text(byId('free-alternatives-yearly'))).toBe('You pay€179.88 a year')
    })
    expect(byId('free-alternative-nextcloud')).toBe(kept)
    expect(kept.querySelector('button')!.getAttribute('aria-expanded')).toBe('true')
  })
})

// The drawer stays the same one when its bill is read again, so a button that leaves it may not take
// the focus along.
describe('focus in the drawer when its Mark paid button goes', () => {
  it('is on the drawer once the bill is paid', async () => {
    await openOnBills({ id: 5, name: 'Dropbox' })
    const sheet = drawer()!.querySelector('[role="dialog"]')
    const button = byId('drawer-mark-paid-btn')!
    button.focus()
    button.click()
    await vi.waitFor(() => {
      expect(byId('mark-paid-outside')).not.toBeNull()
    })
    byId('mark-paid-outside')!.click()
    await vi.waitFor(() => {
      expect(byId('drawer-mark-paid-btn')).toBeNull()
    })
    expect(document.activeElement).toBe(sheet)
    // It holds once the payment is stored and the bills are read again.
    await vi.waitFor(() => {
      expect(text(byId('recurring-drawer-due'))).not.toBe('Paid this cycle')
    })
    expect(drawer()!.querySelector('[role="dialog"]')).toBe(sheet)
    expect(document.activeElement).toBe(sheet)
    press('Escape')
    expect(drawer()).toBeNull()
  })

  it('is on the drawer when the bill was paid elsewhere while Mark paid was asking', async () => {
    await openOnBills({ id: 5, name: 'Dropbox' })
    const button = byId('drawer-mark-paid-btn')!
    button.focus()
    button.click()
    await vi.waitFor(() => {
      expect(byId('mark-paid-outside')).not.toBeNull()
    })
    const paid = bill({ id: 5, name: 'Dropbox', last_paid_date: '2027-01-30', paid: 1 })
    await (await getDB()).put('bills', paid as never)
    invalidateEntity('bills')
    await vi.waitFor(() => {
      expect(byId('drawer-mark-paid-btn')).toBeNull()
    })
    press('Escape')
    expect(byId('mark-paid-outside')).toBeNull()
    expect(document.activeElement).toBe(drawer()!.querySelector('[role="dialog"]'))
  })
})

describe('what the bill costs a year', () => {
  const yearly = async (fields: Row) => {
    await openOnBills({ id: 5, name: 'Dropbox', ...fields })
    await openList()
    return text(byId('free-alternatives-yearly'))
  }

  it('is twelve times a monthly bill', async () => {
    expect(await yearly({ amount: 11.99 })).toBe('You pay€143.88 a year')
  })

  it('is the amount itself for a yearly bill', async () => {
    expect(await yearly({ amount: 119.88, frequency: 'yearly' })).toBe('You pay€119.88 a year')
  })

  it("is written in the person's own currency", async () => {
    localStorage.setItem('localCurrency', 'USD')
    expect(await yearly({ amount: 11.99 })).toBe('You pay$143.88 a year')
  })

  it('is not claimed for a paused one', async () => {
    expect(await yearly({ is_active: 0 })).toBe('Paused, so you pay nothing now')
  })
})

describe('in the editor the Dashboard opens', () => {
  const open = async (fields: Row) => {
    const db = await getDB()
    const stored = bill({ id: 5, name: 'Dropbox', ...fields })
    await db.add('bills', stored as never)
    dispose = render(() => {
      const editor = createBillEditorLauncher()
      return (
        <>
          <button
            type="button"
            data-test-id="open-it"
            onClick={() => {
              editor.openBill(stored as never)
            }}
          />
          <editor.Dialog />
        </>
      )
    }, host)
    byId('open-it')!.click()
    await vi.waitFor(() => {
      expect(byId('bill-modal')).not.toBeNull()
    })
  }

  it('keeps what is typed in the form while the list is read', async () => {
    await open({})
    const amount = () => byId('bill-form-amount') as HTMLInputElement
    amount().value = '15.49'
    amount().dispatchEvent(new InputEvent('input', { bubbles: true }))
    await openList()
    expect(text(byId('free-alternatives-yearly'))).toBe('You pay€143.88 a year')
    press('Escape')
    expect(byId('bill-modal')).not.toBeNull()
    expect(amount().value).toBe('15.49')
    expect(document.activeElement).toBe(row())
  })

  it('opens on the form again after it was shut from the list', async () => {
    await open({})
    await openList()
    byId('free-alternatives-close')!.click()
    expect(byId('bill-modal')).toBeNull()
    byId('open-it')!.click()
    await vi.waitFor(() => {
      expect(row()).not.toBeNull()
    })
    expect(list()).toBeNull()
  })

  it('has no row for a regular bill', async () => {
    await open({ type: 'bill' })
    await settled()
    expect(row()).toBeNull()
  })
})
