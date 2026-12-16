/**
 * Turning off "Holds money lent or borrowed" clears the person on the category's rows (both
 * runtimes, PUT /api/categories/:id). The Categories dialog's form asks first, with the count of
 * rows that name a person (GET /api/categories/:id/person-rows), and does not ask when there are
 * none. Declining sends nothing. Invented values.
 */
import { createRoot } from 'solid-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls: { method: string; url: string; body?: Record<string, unknown> }[] = []
let personRows = 0
let answer = true

vi.mock('../../core/api', () => ({
  apiGet: vi.fn(async (url: string) => {
    calls.push({ method: 'GET', url })
    return { count: personRows }
  }),
  apiPost: vi.fn(async (url: string, body: Record<string, unknown>) => {
    calls.push({ method: 'POST', url, body })
    return { id: 9 }
  }),
  apiPut: vi.fn(async (url: string, body: Record<string, unknown>) => {
    calls.push({ method: 'PUT', url, body })
    return {}
  }),
  showToast: vi.fn(),
}))

const asked: { message: unknown; options: unknown }[] = []
vi.mock('../../core/confirmStore', () => ({
  showConfirm: vi.fn(async (message: unknown, options: unknown) => {
    asked.push({ message, options })
    return answer
  }),
}))

import { createCategoryForm } from '../categoryForm'
import type { EditableCategory } from '../categoryForm'

const LENT: EditableCategory = {
  id: 14,
  name: 'Lent out',
  type: 'expense',
  color: '#f59e0b',
  icon: 'arrow-left-right',
  holds_loans: 1,
  exclude_from_totals: 1,
}

beforeEach(() => {
  calls.length = 0
  asked.length = 0
  personRows = 0
  answer = true
})

async function save(
  category: EditableCategory,
  change: (form: ReturnType<typeof createCategoryForm>) => void
): Promise<boolean> {
  let saved = false
  await createRoot(async (dispose) => {
    const form = createCategoryForm({
      color: '#123456',
      onSaved: () => {
        saved = true
      },
      kinds: true,
      editing: () => category,
    })
    form.open(category)
    change(form)
    await form.submit()
    dispose()
  })
  return saved
}

const puts = () => calls.filter((c) => c.method === 'PUT')

describe('turning off "Holds money lent or borrowed"', () => {
  it('asks with the count of rows that name a person, then saves', async () => {
    personRows = 3
    const saved = await save(LENT, (form) => {
      form.chooseHoldsLoans(false)
    })
    expect(calls[0]).toEqual({ method: 'GET', url: '/api/categories/14/person-rows' })
    expect(asked).toHaveLength(1)
    expect(asked[0].message).toBe(
      'Turning this off clears the person on 3 loan rows. They leave Who owes whom and stay out of your totals.'
    )
    expect(asked[0].options).toMatchObject({ confirmText: 'Turn off', danger: true })
    expect(puts()).toHaveLength(1)
    expect(puts()[0].body).toMatchObject({ holds_loans: false })
    expect(saved).toBe(true)
  })

  it('says the rows count in your totals again when the save also includes them', async () => {
    personRows = 1
    await save(LENT, (form) => {
      form.chooseHoldsLoans(false)
      form.set('exclude_from_totals', false)
    })
    expect(asked[0].message).toBe(
      'Turning this off clears the person on 1 loan row. They count in your totals again.'
    )
  })

  it('sends nothing when the person cancels', async () => {
    personRows = 2
    answer = false
    const saved = await save(LENT, (form) => {
      form.chooseHoldsLoans(false)
    })
    expect(asked).toHaveLength(1)
    expect(puts()).toHaveLength(0)
    expect(saved).toBe(false)
  })

  it('does not ask when no row names a person', async () => {
    personRows = 0
    const saved = await save(LENT, (form) => {
      form.chooseHoldsLoans(false)
    })
    expect(asked).toHaveLength(0)
    expect(puts()).toHaveLength(1)
    expect(saved).toBe(true)
  })

  it('does not count or ask on an edit that leaves the switch on', async () => {
    personRows = 5
    await save(LENT, (form) => form.set('color', '#ddeeff'))
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(0)
    expect(asked).toHaveLength(0)
    expect(puts()).toHaveLength(1)
  })
})
