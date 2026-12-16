/**
 * A refetch of the month's budgets keeps the Budget orbit on screen.
 *
 * The orbit on the Dashboard's Spending preset follows every budget write and every profile
 * switch, and transaction and category writes reach it through the `budgets` fan-out, so it
 * refetches often. Showing its loading state for as long as a fetch was in flight would blank the
 * card on each of those. It reads `.latest` instead, which holds the last figures until the new ones
 * arrive, without re-suspending the page's <Suspense> boundary. (The legacy Dashboard's budget
 * alerts card had the same guard.)
 */
import { Suspense } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bumpProfileVersion, setPage } from '../../../core/appStore'
import { __resetDataVersionsForTest, invalidateEntity } from '../../../core/dataVersions'
import SpendingView from '../SpendingView'
import type { BudgetSummaryRow } from '../SpendingView'

const row = (amount: number, spent: number): BudgetSummaryRow => ({
  id: 1,
  category_id: 2,
  category_name: 'Sample Groceries',
  amount,
  spent,
})

/** Each budgets read waits here until the test answers it. */
let answers: ((rows: BudgetSummaryRow[]) => void)[] = []

vi.mock('../../../core/api', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    apiHouseholdGet: vi.fn(
      (url: string) =>
        new Promise((resolve) => {
          if (!url.startsWith('/api/budgets/summary')) {
            resolve({ dates: {} })
            return
          }
          answers.push((rows) => {
            resolve(rows)
          })
        })
    ),
  }
})

const flush = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  await flush()
  await flush()
  await flush()
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  __resetDataVersionsForTest()
  answers = []
  setPage('dashboard')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

/** The Spending preset inside a Suspense boundary, as the page host renders every page. */
async function mountSpending() {
  dispose = render(
    () => (
      <Suspense fallback={<p data-test-id="page-fallback">Loading page</p>}>
        <SpendingView
          period={{ mode: 'month', year: 2026, month: 8 }}
          periodLabel="September 2026"
          year={2026}
          month={9}
          includeExcluded={false}
          tagId={null}
          metrics={null}
          yearHeatmapDays={[]}
          loadingMetrics={false}
          onCategoryTrace={() => {}}
          onDayTrace={() => {}}
        />
      </Suspense>
    ),
    host
  )
  await settle()
  answers.shift()!([row(2000, 400)])
  await settle()
}

const orbit = () => host.querySelector<HTMLElement>('[data-test-id="spending-budget-orbit"]')!
const pageFallback = () => host.querySelector('[data-test-id="page-fallback"]')

describe('the Budget orbit, while it refetches', () => {
  it.each([
    [
      'a budget write',
      () => {
        invalidateEntity('budgets')
      },
    ],
    [
      'a profile switch',
      () => {
        bumpProfileVersion()
      },
    ],
  ])('keeps the last figures on screen for %s', async (_, refetch) => {
    await mountSpending()
    expect(orbit().textContent).toContain('1,600 left')

    refetch()
    await settle()
    // The new budgets have been asked for and have not arrived.
    expect(answers).toHaveLength(1)
    expect(pageFallback()).toBeNull()
    expect(orbit().querySelector('[aria-busy="true"]')).toBeNull()
    expect(orbit().textContent).toContain('1,600 left')

    answers.shift()!([row(3000, 500)])
    await settle()
    expect(orbit().textContent).toContain('2,500 left')
    expect(orbit().textContent).not.toContain('1,600 left')
  })
})
