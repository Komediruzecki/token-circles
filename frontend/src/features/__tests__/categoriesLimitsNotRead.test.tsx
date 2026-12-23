/**
 * Categories with the month's limits not read. "Set budget" stood on every row then, one with a
 * limit included, as if none were set; and a refresh that failed took the limits off the rows.
 * Invented names and amounts only.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPage } from '../../core/appStore'
import { __resetDataVersionsForTest, invalidateEntity } from '../../core/dataVersions'
import Categories from '../categoriesRedesign/CategoriesRedesign'
import type * as ApiModule from '../../core/api'

const limits = vi.hoisted(() => ({ fail: false, reads: 0 }))

vi.mock('../../core/api', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiModule>()),
  apiHouseholdGet: (url: string) => {
    if (url.startsWith('/api/categories')) {
      return Promise.resolve([
        { id: 11, profile_id: 1, name: 'Groceries', type: 'expense', color: '#59d2a2' },
        { id: 12, profile_id: 1, name: 'Parking', type: 'expense', color: '#ef4444' },
      ])
    }
    limits.reads += 1
    return limits.fail
      ? Promise.reject(new Error('Service unavailable'))
      : Promise.resolve({ allocations: [{ category_id: 11, amount: 250, spent: 40 }] })
  },
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  __resetDataVersionsForTest()
  limits.fail = false
  limits.reads = 0
  setPage('categories')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

const has = (testId: string) => host.querySelector(`[data-test-id="${testId}"]`) !== null

async function open() {
  dispose = render(() => <Categories />, host)
  await vi.waitFor(() => {
    expect(host.querySelectorAll('[data-test-id="category-card"]')).toHaveLength(2)
  })
}

describe('the limits on Categories', () => {
  it('are offered to a category without one, and shown on one that has it', async () => {
    await open()
    expect(has('category-budget-11')).toBe(true)
    expect(has('category-set-budget-12')).toBe(true)
  })

  it('are neither shown nor offered while they could not be read', async () => {
    limits.fail = true
    await open()
    expect(has('category-budget-11')).toBe(false)
    expect(has('category-set-budget-11')).toBe(false)
    expect(has('category-set-budget-12')).toBe(false)

    limits.fail = false
    invalidateEntity('budgets')
    await vi.waitFor(() => {
      expect(has('category-budget-11')).toBe(true)
    })
    expect(has('category-set-budget-12')).toBe(true)
  })

  it('stay on the rows through a refresh that fails', async () => {
    await open()
    limits.fail = true
    invalidateEntity('budgets')
    await vi.waitFor(() => {
      expect(limits.reads).toBe(2)
    })
    await new Promise((done) => setTimeout(done, 0))
    expect(has('category-budget-11')).toBe(true)
    expect(has('category-set-budget-11')).toBe(false)
  })
})
