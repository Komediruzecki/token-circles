/**
 * The bill editor's word on a date more than one period ahead. The audit's monthly row had its
 * first date's year moved on by one, 8 months out, and read "Due in 255 days": the editor took it
 * without a word. It warns now, under the date, and still saves.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBillForm } from '../../billForm'
import { createCategoryForm } from '../../categoryForm'
import BillEditorDialog from '../BillEditorDialog'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 17, 12))
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
})

function mountEditor(due_date: string, frequency: string) {
  const form = createBillForm({ onSaved: () => {} })
  form.open({
    id: 1,
    name: 'Sample Stream',
    amount: 9.99,
    due_date,
    frequency,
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
        categoryForm={createCategoryForm({ color: '#2266aa', onSaved: () => {} })}
        categoryOpen={false}
        onAddCategory={() => {}}
        onCloseCategory={() => {}}
      />
    ),
    host
  )
  return form
}

const dateField = () => host.querySelector<HTMLInputElement>('[data-test-id="bill-form-date"]')!

const describedBy = (element: HTMLElement): string =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ')

describe('a date more than one period ahead', () => {
  it('is questioned under the field, and the question goes once the period fits it', () => {
    const form = mountEditor('2027-08-17', 'monthly')
    expect(describedBy(dateField())).toBe(
      "That's 8 months away, and this subscription is monthly. Is the year right?"
    )

    form.set('frequency', 'yearly')
    expect(describedBy(dateField())).toBe('')
    // Within one period, nothing is said either.
    form.set('frequency', 'monthly')
    form.set('due_date', '2027-01-10')
    expect(describedBy(dateField())).toBe('')
  })
})
