/**
 * What autopay says now that it records the payment (shared/billAutopay.ts): the editor's help
 * under the Autopay switch, and the drawer's line for a payment autopay recorded. Invented names
 * and amounts.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createBillForm } from '../../billForm'
import { paymentLine } from '../../billPayment'
import { createCategoryForm } from '../../categoryForm'
import BillEditorDialog from '../BillEditorDialog'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

describe('the bill editor', () => {
  it('says what the Autopay switch does', () => {
    const form = createBillForm({ onSaved: () => {} })
    form.open({
      id: 1,
      name: 'Example Streaming',
      amount: 9.99,
      due_date: '2026-11-15',
      frequency: 'monthly',
      type: 'subscription',
      autopay: true,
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
    const text = document.body.textContent!.replace(/\s+/g, ' ')
    // Behind the "i" beside its title.
    const said =
      "The app records the payment on its due date. On an account you import, your bank's line is the payment instead."
    expect(
      Array.from(document.querySelectorAll('[data-info-tip]')).map((tip) =>
        tip.getAttribute('aria-label')
      )
    ).toContain(said)
    expect(text).not.toContain(said)
    expect(text).not.toContain('Indicate that this charge is paid automatically.')
  })
})

describe("the drawer's payment line", () => {
  it('says autopay recorded it, and the day', () => {
    expect(paymentLine({ kind: 'autopay', paid_date: '2026-11-15' })).toBe(
      'Autopay recorded it · 15 Nov'
    )
    expect(paymentLine({ kind: 'matched', paid_date: '2026-11-15' })).toBe(
      'Linked to a charge · 15 Nov'
    )
  })
})
