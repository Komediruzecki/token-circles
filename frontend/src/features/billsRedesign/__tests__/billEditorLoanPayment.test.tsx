/**
 * "This is a loan payment" in the bill editor: a saved bill the bank takes for a loan is converted
 * into the loan's payment, in the bill's own profile, which a household view need not have active.
 * A bill that pays a loan already says so instead. Invented names and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiGet, apiPut, showToast } from '../../../core/api'
import { setCurrentProfile, setProfiles } from '../../../core/appStore'
import { createBillForm } from '../../billForm'
import BillEditorDialog from '../BillEditorDialog'

vi.mock('../../../core/api', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  apiGet: vi.fn(),
  apiPut: vi.fn(async () => ({ ok: true })),
  showToast: vi.fn(),
}))

// Personal (1) is active; the bill is Family's (2).
const OWNER = 2
let host: HTMLDivElement
let dispose: (() => void) | undefined
let stored: Record<string, unknown>

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((res) => setTimeout(res, 0))
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

beforeEach(() => {
  setProfiles([
    { id: 1, name: 'Personal' },
    { id: 2, name: 'Family' },
  ] as never)
  setCurrentProfile({ id: 1, name: 'Personal' } as never)
  stored = {
    id: 61,
    name: 'Northwind Bank',
    amount: 640,
    due_date: '2026-10-10',
    day_of_month: 10,
    profile_id: OWNER,
    type: 'subscription',
    loan_id: null,
    last_paid_date: null,
  }
  vi.mocked(apiGet).mockImplementation(async (path: string) => {
    if (path === '/api/bills/61') return structuredClone(stored)
    if (path === '/api/loans')
      return [
        { id: 3, name: 'Car loan', profile_id: OWNER },
        { id: 8, name: 'Personal loan', profile_id: 1 },
      ]
    throw new Error(`unexpected read ${path}`)
  })
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  document.body.innerHTML = ''
  vi.mocked(apiGet).mockReset()
  vi.mocked(apiPut).mockClear()
})

function mountEditor() {
  const form = createBillForm({ onSaved: () => {} })
  form.open({
    id: 61,
    profile_id: OWNER,
    name: 'Northwind Bank',
    amount: 640,
    due_date: '2026-10-10',
    frequency: 'monthly',
    type: 'subscription',
    autopay: false,
  })
  dispose = render(
    () => (
      <BillEditorDialog
        open
        form={form}
        editing
        categories={[]}
        onClose={() => {}}
        billId={61}
        profileId={OWNER}
      />
    ),
    host
  )
  return form
}

/** Opens the three dots, which are loaded on demand, and waits for one of their items. */
async function fromMenu(item: string): Promise<HTMLElement> {
  await vi.waitFor(() => {
    expect(q('bill-editor-more')).not.toBeNull()
  })
  q('bill-editor-more')!.click()
  await settle()
  const found = document.querySelector<HTMLElement>(`[data-test-id="${item}"]`)
  if (!found) throw new Error(`no ${item} in the menu`)
  return found
}

describe('the bill editor', () => {
  it('offers "This is a loan payment" and converts the bill in its own profile', async () => {
    const form = mountEditor()
    const item = await fromMenu('bill-editor-loan-payment')
    expect(item.textContent).toBe('This is a loan payment')
    item.click()
    await settle()

    expect(vi.mocked(apiGet)).toHaveBeenCalledWith('/api/loans', 'active', { profileId: OWNER })
    const choices = [...document.querySelectorAll('[data-test-id="loan-payment-choice"]')]
    expect(choices.map((c) => c.textContent)).toEqual(['Car loan'])
    ;(choices[0] as HTMLElement).click()
    await settle()

    expect(vi.mocked(apiPut)).toHaveBeenCalledWith(
      '/api/bills/61',
      { loan_id: 3, type: 'bill' },
      { profileId: OWNER }
    )
    expect(form.values.type).toBe('bill')
  })

  it('says a bill that pays a loan is a loan payment, and does not offer it again', async () => {
    stored = { ...stored, loan_id: 3, type: 'bill' }
    mountEditor()
    await vi.waitFor(() => {
      expect(q('bill-editor-loan-badge')?.textContent).toBe('A loan payment')
    })
    await fromMenu('bill-editor-unbind')
    expect(document.querySelector('[data-test-id="bill-editor-loan-payment"]')).toBeNull()
  })

  it('"Not a loan payment" takes the bill off its loan, in its own profile', async () => {
    stored = { ...stored, loan_id: 3, type: 'bill' }
    mountEditor()
    const button = await fromMenu('bill-editor-unbind')
    expect(button.textContent).toBe('Not a loan payment')
    button.click()
    await settle()
    expect(vi.mocked(apiPut)).toHaveBeenCalledWith(
      '/api/bills/61',
      { loan_id: null },
      { profileId: OWNER }
    )
    expect(vi.mocked(showToast)).toHaveBeenCalledWith(
      "It's a plain bill again. Its payments stay on it.",
      'success'
    )
  })
})
