/** A toast's buttons: the second action, the first, then the cross. Each press closes the toast. */
import { render } from 'solid-js/web'
import { afterEach, expect, it, vi } from 'vitest'
import { addToast, removeToast, toasts } from '../../core/toastStore'
import ToastContainer from '../ToastContainer'

let dispose = () => {}

afterEach(() => {
  dispose()
  for (const toast of toasts()) removeToast(toast.id)
  document.body.replaceChildren()
})

it('draws both actions before the cross, and either one closes the toast', () => {
  dispose = render(() => <ToastContainer />, document.body)
  const undo = vi.fn()
  const show = vi.fn()
  const linked = () => {
    addToast('Linked 3 payments.', 'success', {
      action: { label: 'Undo', onClick: undo },
      also: { label: 'Show', onClick: show },
    })
    return [...document.querySelectorAll('button')]
  }
  const names = (buttons: Element[]) =>
    buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)
  const buttons = linked()
  expect(names(buttons)).toEqual(['Show', 'Undo', 'Dismiss notification'])
  buttons[0]!.click()
  expect([show, undo].map((f) => f.mock.calls.length)).toEqual([1, 0])
  expect(toasts()).toHaveLength(0)
  linked()[1]!.click()
  expect([show, undo].map((f) => f.mock.calls.length)).toEqual([1, 1])
  expect(toasts()).toHaveLength(0)
})
