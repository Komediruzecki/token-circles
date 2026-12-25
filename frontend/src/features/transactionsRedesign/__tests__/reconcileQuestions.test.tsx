/**
 * Marking entries as reconciled: the question before it, and what is marked.
 *
 * One press marked every open entry a person had, right under the button for the ticked ones, with no
 * question. The two are apart now: the bar over the selection asks for the ticked entries, the page's menu
 * for all that is left, with their number. What each marks is what it marked before: the ticked ids, and
 * every entry of the open profile, whatever the period and the filters show.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import ConfirmDialog from '../../../components/ConfirmDialog'
import { api } from '../../../core/api'
import { setProfiles } from '../../../core/appStore'
import { getDB } from '../../../core/storage/idb'
import { toasts } from '../../../core/toastStore'
import { askToReconcile, askToReconcileAll } from '../reconcile'
import TransactionTools from '../TransactionTools'

let host: HTMLDivElement
let dispose: (() => void) | undefined

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const question = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const lastToast = () => toasts().at(-1)?.message

beforeAll(async () => {
  await import('../../../core/storage/localApiRouter')
}, 60_000)

/** Two profiles, both shown. Of the first: three entries to mark, one marked, one from before 2000. */
beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('selectedProfileIds', JSON.stringify([1, 2]))
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  const made = '2026-01-01T00:00:00.000Z'
  await db.add('profiles', { id: 1, name: 'Personal', created_at: made })
  await db.add('profiles', { id: 2, name: 'Workshop', created_at: made })
  const entry = (id: number, profile_id: number, date: string, reconciled = 0) =>
    db.add('transactions', {
      id,
      profile_id,
      date,
      reconciled,
      type: 'expense',
      amount: 10,
      currency: 'EUR',
      description: `Entry ${id}`,
      created_at: made,
    } as never)
  await entry(1, 1, '2026-03-10')
  await entry(2, 1, '2019-07-01')
  await entry(3, 1, '2026-03-12')
  await entry(4, 1, '2026-03-13', 1)
  await entry(5, 1, '1998-05-01')
  await entry(6, 2, '2026-03-14')
  setProfiles([
    { id: 1, name: 'Personal' },
    { id: 2, name: 'Workshop' },
  ] as never)
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  setProfiles([])
  localStorage.clear()
  vi.restoreAllMocks()
})

const marked = async () =>
  (await (await getDB()).getAll('transactions'))
    .filter((t) => Boolean(t.reconciled))
    .map((t) => t.id)

describe('the ticked entries', () => {
  it('asks one question with their number, and marks them and no other', async () => {
    dispose = render(() => <ConfirmDialog />, host)
    const done = askToReconcile([1, 3])
    await vi.waitFor(() => {
      expect(question()).not.toBeNull()
    })
    expect(text(question()!.querySelector('h2'))).toBe('Mark 2 entries as reconciled?')
    // The title says it all: nothing under it, and nothing named as its description.
    expect(question()!.querySelector('p')).toBeNull()
    expect(question()!.hasAttribute('aria-describedby')).toBe(false)
    expect(text(question())).not.toContain('all')
    expect(await marked()).toEqual([4])

    byTestId('confirm-accept')!.click()
    await done
    expect((await marked()).sort()).toEqual([1, 3, 4])
    expect(lastToast()).toBe('2 entries marked as reconciled')
  })

  it('Cancel marks nothing', async () => {
    dispose = render(() => <ConfirmDialog />, host)
    const done = askToReconcile([1])
    await vi.waitFor(() => {
      expect(text(question()?.querySelector('h2'))).toBe('Mark 1 entry as reconciled?')
    })
    byTestId('confirm-cancel')!.click()
    await done
    expect(await marked()).toEqual([4])
  })
})

describe('every entry that is left', () => {
  it('says how many it would mark, of which profile, and marks those', async () => {
    dispose = render(() => <ConfirmDialog />, host)
    const done = askToReconcileAll()
    await vi.waitFor(() => {
      expect(question()).not.toBeNull()
    })
    // Three: not the other profile's, though it is shown, nor the one from before 2000, which the
    // write leaves out and the question says so.
    expect(text(question()!.querySelector('h2'))).toBe('Mark 3 entries as reconciled?')
    const lines = [...question()!.querySelectorAll('p')].map(text)
    expect(lines).toEqual([
      'Every entry not marked yet, from any date and whatever the filters show.',
      'Profile: Personal',
      '1 entry is marked already.',
      '1 entry dated before 2000 or after 2099 stays as it is.',
    ])
    expect(await marked()).toEqual([4])

    byTestId('confirm-accept')!.click()
    await done
    expect((await marked()).sort()).toEqual([1, 2, 3, 4])
    expect(lastToast()).toBe('3 entries marked as reconciled')
  })

  it('asks nothing when nothing is left, and says what is', async () => {
    const db = await getDB()
    const mark = async (id: number) =>
      db.put('transactions', { ...(await db.get('transactions', id))!, reconciled: 1 } as never)
    for (const id of [1, 2, 3]) await mark(id)
    dispose = render(() => <ConfirmDialog />, host)
    await askToReconcileAll()
    expect(question()).toBeNull()
    expect(lastToast()).toBe('1 entry dated before 2000 or after 2099 stays as it is.')

    await mark(5)
    await askToReconcileAll()
    expect(question()).toBeNull()
    expect(lastToast()).toBe('Every entry is reconciled already')
  })

  it('names no profile where there is only one', async () => {
    setProfiles([{ id: 1, name: 'Personal' }] as never)
    dispose = render(() => <ConfirmDialog />, host)
    const done = askToReconcileAll()
    await vi.waitFor(() => {
      expect(question()).not.toBeNull()
    })
    expect(text(question())).not.toContain('Personal')
    byTestId('confirm-cancel')!.click()
    await done
  })

  it('stays open and says so when it could not mark them', async () => {
    vi.spyOn(api, 'reconcileByDateRange').mockRejectedValueOnce(new Error('offline'))
    dispose = render(() => <ConfirmDialog />, host)
    const done = askToReconcileAll()
    await vi.waitFor(() => {
      expect(question()).not.toBeNull()
    })
    byTestId('confirm-accept')!.click()
    await vi.waitFor(() => {
      expect(text(question())).toContain("Couldn't mark them as reconciled. Try again.")
    })
    expect(await marked()).toEqual([4])
    byTestId('confirm-cancel')!.click()
    await done
  })
})

describe("the page's menu", () => {
  const open = () => {
    byTestId('tx-tools')!.click()
    return [...byTestId('tx-tools-list')!.querySelectorAll('[role="menuitem"]')].map(text)
  }

  it('holds the tools, with Select multiple only where rows are ticked in a mode', () => {
    dispose = render(() => <TransactionTools uncategorized={6} onAutoCategorize={() => {}} />, host)
    expect(open()).toEqual(['Auto-categorize (6)', 'Mark all as reconciled'])
    dispose()
    const onToggle = vi.fn()
    dispose = render(
      () => (
        <TransactionTools
          uncategorized={0}
          onAutoCategorize={() => {}}
          selection={{ on: () => false, onToggle }}
        />
      ),
      host
    )
    expect(open()).toEqual(['Auto-categorize', 'Select multiple', 'Mark all as reconciled'])
    byTestId('tx-select-mode')!.click()
    expect(onToggle).toHaveBeenCalledTimes(1)
  })

  it('asks before it marks them all', async () => {
    dispose = render(
      () => (
        <>
          <TransactionTools uncategorized={0} onAutoCategorize={() => {}} />
          <ConfirmDialog />
        </>
      ),
      host
    )
    open()
    byTestId('tx-reconcile-all')!.click()
    await vi.waitFor(() => {
      expect(text(question()?.querySelector('h2'))).toBe('Mark 3 entries as reconciled?')
    })
    expect(await marked()).toEqual([4])
    byTestId('confirm-cancel')!.click()
  })
})
