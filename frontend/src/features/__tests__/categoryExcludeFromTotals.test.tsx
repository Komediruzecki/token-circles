/**
 * End-to-end local-first UI test for Plan B, on the Categories page that ships
 * (categoriesRedesign/CategoriesRedesign.tsx):
 * - Creating and editing a category with "Exclude from totals & charts".
 * - Badge visibility on category rows, and the Excluded count in the page's summary strip.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { asked, type } from '../../components/lineForm/testing'
import { setPage } from '../../core/appStore'
import { pageAdds } from '../../core/pageAddsRegistry'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import Categories from '../categoriesRedesign/CategoriesRedesign'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await import('../../core/storage/localApiRouter')
}, 60_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Personal', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('categories', {
    id: 1,
    profile_id: 1,
    name: 'Groceries',
    type: 'expense',
    color: '#59d2a2',
    icon: 'shopping-cart',
    parent_id: null,
    tax_deductible: false,
    exclude_from_totals: false,
    created_at: '2026-01-01T00:00:00.000Z',
  })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  for (const t of [...toasts()]) removeToast(t.id)
})

/** The number under "Excluded" in the summary strip. */
const excludedCount = () =>
  Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="categories-kpi-strip"] > div'))
    .find((cell) => cell.firstElementChild?.textContent?.trim() === 'Excluded')
    ?.children[1]?.textContent?.trim()

describe('Categories page exclude_from_totals toggle', () => {
  it('creates an excluded category, displays its badge, and toggles it off on edit', async () => {
    setPage('categories')
    dispose = render(() => <Categories />, host)

    // Wait for initial category list
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Groceries')
    })

    // Open Add Category modal
    pageAdds('categories')
      .find((a) => a.testId === 'add-category-btn')!
      .run()
    // Few categories need it, so it waits under the line, and comes onto it turned on.
    const excluded = () =>
      host.querySelector<HTMLElement>('[data-test-id="category-exclude-from-totals"]')
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="line-add-exclude_from_totals"]')).toBeTruthy()
    })
    expect(excluded()).toBeNull()

    type(asked(host, 'Name'), 'Borrowed')
    host.querySelector<HTMLElement>('[data-test-id="line-add-exclude_from_totals"]')!.click()
    expect(excluded()?.getAttribute('aria-checked')).toBe('true')

    host
      .querySelector<HTMLFormElement>('[data-test-id="category-modal-overlay"] form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))

    await vi.waitFor(() => {
      expect(host.textContent).toContain('Borrowed')
      expect(host.querySelector('[data-test-id="category-excluded-badge"]')?.textContent).toContain(
        'Excluded from totals'
      )
    })
    expect(excludedCount()).toBe('1')

    // Budgets lists no category kept out of totals, so its row says its type and offers no budget.
    const slotOf = (name: string) =>
      Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="category-card"]')).find((row) =>
        row.querySelector('[data-test-id="category-name"]')?.textContent?.includes(name)
      )!
    const offersBudget = (name: string) =>
      slotOf(name).querySelector('[data-test-id^="category-set-budget-"]') !== null
    expect(offersBudget('Groceries')).toBe(true)
    expect(offersBudget('Borrowed')).toBe(false)
    expect(slotOf('Borrowed').textContent).toContain('Expense')

    // Edit Borrowed and turn it off
    const editBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Edit Borrowed"]')!
    editBtn.click()
    await vi.waitFor(() => {
      expect(excluded()?.getAttribute('aria-checked')).toBe('true')
    })
    excluded()!.click()

    host
      .querySelector<HTMLFormElement>('[data-test-id="category-modal-overlay"] form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))

    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="category-excluded-badge"]')).toBeNull()
    })
    expect(excludedCount()).toBe('0')
    expect(offersBudget('Borrowed')).toBe(true)
  })
})
