/**
 * pageAdds: the list of each page's adds, plain data that another client can read. The registry
 * the pages fill as they mount is pageAddsRegistry.ts.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  ADD_TRANSACTION,
  MAX_PAGE_ADDS,
  PAGE_ADDS,
  pageAddSpecs,
  pageAddsProblems,
  withRuns,
} from '../pageAdds'
import type { PageAddSpec } from '../pageAdds'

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
      { id: 'bill', label: 'Add bill', thing: 'Bill', icon: 'bills', testId: 'a' },
      {
        id: 'subscription',
        label: 'Add subscription',
        thing: 'Subscription',
        icon: 'subscription',
        testId: 'b',
      },
      {
        id: 'catalog',
        label: 'Add from the catalog',
        thing: 'Catalog',
        icon: 'bills',
        testId: 'c',
      },
    ] as const
    expect(pageAddsProblems({ bills: three })).toEqual([
      'bills lists 3 adds; at most 2 fit beside Add transaction',
    ])
  })

  it('lists the ten pages that had an add in their header, Budgets in place of its section add, and Who owes whom', () => {
    expect(Object.keys(PAGE_ADDS).sort()).toEqual(
      [
        'accounts',
        'bills',
        'budgets',
        'categories',
        'goals',
        'housing',
        'loans',
        'people',
        'portfolio',
        'retirement',
        'tags',
      ].sort()
    )
    expect('transactions' in PAGE_ADDS).toBe(false)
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
      people: ['Add person'],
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
      people: ['add-person-btn'],
    })
  })

  it('does not list Add transaction as a page add, and catches a list that does', () => {
    expect(ADD_TRANSACTION).toMatchObject({ label: 'Add transaction', key: 'T' })
    expect(
      pageAddsProblems({
        bills: [
          {
            id: 'transaction',
            label: 'Add transaction',
            thing: 'Transaction',
            icon: 'transactions',
            testId: 'x',
          },
        ],
      })
    ).toContain('bills lists Add transaction, which the button adds itself')
  })

  it('catches an id or test id used twice and a label that is not a verb and a thing', () => {
    expect(
      pageAddsProblems({
        goals: [
          { id: 'goal', label: 'New Goal', thing: 'Goal', icon: 'goals', testId: 'add-goal-btn' },
          { id: 'goal', label: 'Add goal', thing: 'Goal', icon: 'goals', testId: 'add-goal-btn' },
        ],
      })
    ).toEqual([
      'goals: "New Goal" is not "Add" and a thing in sentence case',
      'goals lists the id "goal" twice',
      'goals reuses the test id "add-goal-btn" of goals goal',
    ])
  })
})

describe("a page's adds with what they run", () => {
  it("lists a page's adds in the list's order, whatever order the runs come in", () => {
    const bill = vi.fn()
    const subscription = vi.fn()
    const adds = withRuns('bills', { subscription, bill })
    expect(adds.map((a) => a.id)).toEqual(['bill', 'subscription'])
    expect(adds[0]).toMatchObject({ label: 'Add bill', icon: 'bills', testId: 'add-bill-btn' })
    adds[1].run()
    expect(subscription).toHaveBeenCalledTimes(1)
    expect(bill).not.toHaveBeenCalled()
  })

  it('offers only the adds given a run, and none for a page without adds of its own', () => {
    expect(withRuns('bills', { bill: () => {} }).map((a) => a.id)).toEqual(['bill'])
    expect(withRuns('dashboard', { widget: () => {} })).toEqual([])
    expect(pageAddSpecs('dashboard')).toEqual([])
    expect(pageAddSpecs('accounts').map((a) => a.id)).toEqual(['account'])
  })

  it('leaves out a run for an add that is not in the list', () => {
    expect(withRuns('bills', { catalog: () => {}, bill: () => {} }).map((a) => a.id)).toEqual([
      'bill',
    ])
  })
})
