/**
 * End-to-end local-first UI test for Plan B, on the Categories page that ships
 * (categoriesRedesign/CategoriesRedesign.tsx):
 * - Creating and editing a category with "Exclude from totals & charts".
 * - Badge visibility on category rows, and the Excluded count in the page's summary strip.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { pageAdds } from '../../core/pageAddsRegistry'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import Categories from '../categoriesRedesign/CategoriesRedesign'

vi.mock('../../components/Chart', () => ({ default: () => null }))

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
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="category-exclude-from-totals"]')).toBeTruthy()
    })

    const nameInput = host.querySelector<HTMLInputElement>('input[placeholder*="Food"]')!
    nameInput.value = 'Borrowed'
    nameInput.dispatchEvent(new Event('input', { bubbles: true }))

    const excludeBox = host.querySelector<HTMLInputElement>(
      '[data-test-id="category-exclude-from-totals"]'
    )!
    excludeBox.checked = true
    excludeBox.dispatchEvent(new Event('change', { bubbles: true }))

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

    // Edit Borrowed and untick exclude_from_totals
    const editBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Edit Borrowed"]')!
    editBtn.click()
    await vi.waitFor(() => {
      const box = host.querySelector<HTMLInputElement>(
        '[data-test-id="category-exclude-from-totals"]'
      )
      expect(box?.checked).toBe(true)
    })

    const box = host.querySelector<HTMLInputElement>(
      '[data-test-id="category-exclude-from-totals"]'
    )!
    box.checked = false
    box.dispatchEvent(new Event('change', { bubbles: true }))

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
