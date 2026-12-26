/**
 * A budget and its carrying over are two requests, one after the other. When the second fails the form
 * stays open, and Save sends what is still missing: not the budget once more.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { removeToast, toasts } from '../../core/toastStore'
import { createBudgetForm } from '../budgetForm'

const GROCERIES = 1
const said = () => toasts().map((toast) => toast.message)
let asked: string[]
let refuse: boolean

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  for (const toast of toasts()) removeToast(toast.id)
  asked = []
  refuse = true
  const answer = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
      asked.push(`${init?.method ?? 'GET'} ${url.pathname}`)
      if (url.pathname === '/api/budgets/allocate') return answer({ id: 7 })
      return refuse ? answer({ error: 'Not now.' }, 400) : answer({ ok: true })
    })
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('sends only what is missing on a second try, after the carrying over alone was refused', async () => {
  const onSaved = vi.fn()
  const form = createBudgetForm({ month: () => '2026-12', nameOf: () => 'Groceries', onSaved })
  form.open({ category_id: GROCERIES, id: null, amount: null, rollover_enabled: false })
  form.set('amount', '90')
  form.set('rollover_enabled', true)

  await form.submit()
  expect(asked).toEqual(['POST /api/budgets/allocate', 'PUT /api/budgets/7/rollover'])
  expect(form.notice()).toBe('Not now.')
  expect(onSaved).not.toHaveBeenCalled()
  expect(said()).toEqual(['Set the Groceries budget for December 2026 to €90.00.'])

  asked = []
  refuse = false
  await form.submit()
  expect(asked).toEqual(['PUT /api/budgets/7/rollover'])
  expect(onSaved).toHaveBeenCalledOnce()
  expect(said()).toHaveLength(2)
})
