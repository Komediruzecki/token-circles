/**
 * pageAdds: the list of each page's adds, and the registry the pages fill as they mount.
 */
import { createComputed, createRoot } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ADD_TRANSACTION,
  MAX_PAGE_ADDS,
  PAGE_ADDS,
  pageAdds,
  pageAddsProblems,
  registerPageAdds,
  usePageAdds,
} from '../pageAdds'
import type { PageAddSpec } from '../pageAdds'

const undo: Array<() => void> = []
afterEach(() => {
  for (const dispose of undo.splice(0)) dispose()
})
const register = (...args: Parameters<typeof registerPageAdds>) => {
  const dispose = registerPageAdds(...args)
  undo.push(dispose)
  return dispose
}

describe('PAGE_ADDS', () => {
  it('has nothing wrong with it', () => {
    expect(pageAddsProblems(PAGE_ADDS as Record<string, readonly PageAddSpec[]>)).toEqual([])
  })

  it('gives every page two adds at most, so a fan holds three chips with Add transaction', () => {
    expect(MAX_PAGE_ADDS).toBe(2)
    for (const adds of Object.values(PAGE_ADDS)) {
      expect(adds!.length).toBeGreaterThan(0)
      expect(adds!.length).toBeLessThanOrEqual(MAX_PAGE_ADDS)
    }
  })

  it('fails a page that lists a third add', () => {
    const three = [
      { id: 'bill', label: 'Add bill', icon: 'bills', testId: 'a' },
      { id: 'subscription', label: 'Add subscription', icon: 'subscription', testId: 'b' },
      { id: 'catalog', label: 'Add from the catalog', icon: 'bills', testId: 'c' },
    ] as const
    expect(pageAddsProblems({ bills: three })).toEqual([
      'bills lists 3 adds; at most 2 fit beside Add transaction',
    ])
  })

  it('lists the ten pages that had an add in their header, Budgets in place of its section add', () => {
    expect(Object.keys(PAGE_ADDS).sort()).toEqual(
      [
        'accounts',
        'bills',
        'budgets',
        'categories',
        'goals',
        'housing',
        'loans',
        'portfolio',
        'retirement',
        'tags',
      ].sort()
    )
    expect(PAGE_ADDS.transactions).toBeUndefined()
  })

  it('says what each add does, with Bills listing both of its kinds', () => {
    const labels = Object.fromEntries(
      Object.entries(PAGE_ADDS).map(([page, adds]) => [page, adds!.map((a) => a.label)])
    )
    expect(labels).toEqual({
      bills: ['Add bill', 'Add subscription'],
      accounts: ['Add account'],
      categories: ['Add category'],
      goals: ['Add goal'],
      loans: ['Add loan'],
      housing: ['Add housing cost'],
      portfolio: ['Add holding'],
      retirement: ['Add retirement goal'],
      tags: ['Add tag'],
      budgets: ['Add allocation'],
    })
  })

  it("keeps each header add's test id on its chip", () => {
    const ids = Object.fromEntries(
      Object.entries(PAGE_ADDS).map(([page, adds]) => [page, adds!.map((a) => a.testId)])
    )
    expect(ids).toMatchObject({
      bills: ['add-bill-btn', 'add-subscription-btn'],
      accounts: ['add-account-btn'],
      categories: ['add-category-btn'],
      goals: ['add-goal-btn'],
      loans: ['add-loan-btn'],
      housing: ['add-housing-btn'],
      portfolio: ['add-holding-btn'],
      retirement: ['add-retirement-goal-btn'],
    })
  })

  it('does not list Add transaction as a page add, and catches a list that does', () => {
    expect(ADD_TRANSACTION).toMatchObject({ label: 'Add transaction', key: 'T' })
    expect(
      pageAddsProblems({
        bills: [{ id: 'transaction', label: 'Add transaction', icon: 'transactions', testId: 'x' }],
      })
    ).toContain('bills lists Add transaction, which the button adds itself')
  })

  it('catches an id or test id used twice and a label that is not a verb and a thing', () => {
    expect(
      pageAddsProblems({
        goals: [
          { id: 'goal', label: 'New Goal', icon: 'goals', testId: 'add-goal-btn' },
          { id: 'goal', label: 'Add goal', icon: 'goals', testId: 'add-goal-btn' },
        ],
      })
    ).toEqual([
      'goals: "New Goal" is not "Add" and a thing in sentence case',
      'goals lists the id "goal" twice',
      'goals reuses the test id "add-goal-btn" of goals goal',
    ])
  })
})

describe('the registry', () => {
  it('is empty for a page that has not mounted, and for a page without adds', () => {
    expect(pageAdds('bills')).toEqual([])
    expect(pageAdds('dashboard')).toEqual([])
  })

  it("lists a page's adds in the list's order, whatever order they were registered in", () => {
    const bill = vi.fn()
    const subscription = vi.fn()
    register('bills', { subscription, bill })
    const adds = pageAdds('bills')
    expect(adds.map((a) => a.id)).toEqual(['bill', 'subscription'])
    expect(adds[0]).toMatchObject({ label: 'Add bill', icon: 'bills', testId: 'add-bill-btn' })
    adds[1].run()
    expect(subscription).toHaveBeenCalledTimes(1)
    expect(bill).not.toHaveBeenCalled()
  })

  it('offers only the adds a page registered', () => {
    register('bills', { bill: () => {} })
    expect(pageAdds('bills').map((a) => a.id)).toEqual(['bill'])
  })

  it('refuses an add that is not in the list', () => {
    expect(() => registerPageAdds('bills', { catalog: () => {} })).toThrow(
      'bills has no add "catalog"'
    )
    expect(() => registerPageAdds('dashboard', { widget: () => {} })).toThrow()
    expect(pageAdds('bills')).toEqual([])
  })

  it('takes the adds back when the page goes, and leaves a newer registration in place', () => {
    const first = register('accounts', { account: () => {} })
    first()
    expect(pageAdds('accounts')).toEqual([])

    const older = register('accounts', { account: () => {} })
    const newer = vi.fn()
    register('accounts', { account: newer })
    older()
    const adds = pageAdds('accounts')
    expect(adds).toHaveLength(1)
    adds[0].run()
    expect(newer).toHaveBeenCalledTimes(1)
  })

  it('registers from a component as it mounts and takes it back as it is disposed', () => {
    const dispose = createRoot((done) => {
      usePageAdds('tags', { tag: () => {} })
      return done
    })
    expect(pageAdds('tags').map((a) => a.label)).toEqual(['Add tag'])
    dispose()
    expect(pageAdds('tags')).toEqual([])
  })

  it('is reactive: a reader sees a page register and leave', () => {
    const seen: number[] = []
    const dispose = createRoot((done) => {
      // A computation that reads the list, as the button does.
      createComputed(() => {
        seen.push(pageAdds('loans').length)
      })
      return done
    })
    const stop = registerPageAdds('loans', { loan: () => {} })
    stop()
    dispose()
    expect(seen).toEqual([0, 1, 0])
  })
})
