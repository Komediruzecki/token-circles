/**
 * Views' Reset to defaults. It looked dead: no hover, and with everything at its default a press
 * changed nothing and said nothing. Now it says why it cannot be pressed, keeps focus while it
 * cannot, and says when it has put the view back.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VISIBLE, widgetsAtDefaults } from '../../../core/dashboardWidgets'
import HeaderPanel from '../HeaderPanel'

vi.mock('../SearchPanel', () => ({ default: () => null }))
vi.mock('../ActivityPanel', () => ({ default: () => null }))

let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
})

function mount(start: string[]) {
  const [visible, setVisible] = createSignal(start)
  const onResetWidgets = vi.fn(() => setVisible([...DEFAULT_VISIBLE]))
  const onToggleWidget = vi.fn((id: string) =>
    setVisible((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  )
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <HeaderPanel
        kind="views"
        focus="overview"
        onSelectFocus={() => {}}
        onClose={() => {}}
        tags={[]}
        selectedTagId={null}
        onSelectTag={() => {}}
        onRefresh={() => {}}
        visibleWidgets={visible()}
        atDefaults={widgetsAtDefaults(visible(), [])}
        onToggleWidget={onToggleWidget}
        onResetWidgets={onResetWidgets}
      />
    ),
    host
  )
  const reset = () =>
    host!.querySelector<HTMLButtonElement>('[data-test-id="dashboard-views-reset"]')!
  const note = () => host!.querySelector('[data-test-id="dashboard-views-reset-note"]')
  return { reset, note, onResetWidgets, onToggleWidget }
}

describe('Reset to defaults in Views', () => {
  it('cannot be pressed while the view is at its defaults, and says so', () => {
    const { reset, note, onResetWidgets } = mount([...DEFAULT_VISIBLE])
    expect(reset().textContent).toBe('Reset to defaults')
    expect(reset().getAttribute('aria-disabled')).toBe('true')
    // aria-disabled, not disabled: a keyboard user keeps their place on it.
    expect(reset().disabled).toBe(false)
    expect(note()?.textContent).toBe('Already at defaults.')
    expect(reset().getAttribute('aria-describedby')).toBe(note()?.id)
    reset().click()
    expect(onResetWidgets).not.toHaveBeenCalled()
  })

  it('can be pressed once a card is switched off, and says it put the view back', () => {
    const { reset, note, onResetWidgets } = mount(
      DEFAULT_VISIBLE.filter((id) => id !== 'next-step')
    )
    expect(reset().getAttribute('aria-disabled')).toBeNull()
    expect(note()).toBeNull()
    reset().focus()
    reset().click()
    expect(onResetWidgets).toHaveBeenCalledTimes(1)
    expect(note()?.textContent).toBe('Back to defaults.')
    expect(note()?.getAttribute('role')).toBe('status')
    expect(reset().getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(reset())
  })

  it('lists Your next step first, so a hidden progress card is switched back on here', () => {
    const { onToggleWidget } = mount(DEFAULT_VISIBLE.filter((id) => id !== 'next-step'))
    const rows = [...host!.querySelectorAll('[data-test-id^="dashboard-views-row-"]')]
    expect(rows[0]!.getAttribute('data-test-id')).toBe('dashboard-views-row-next-step')
    expect(rows[0]!.textContent).toContain('Your next step')
    const box = rows[0]!.querySelector('input[type="checkbox"]') as HTMLInputElement
    expect(box.checked).toBe(false)
    box.click()
    expect(onToggleWidget).toHaveBeenCalledWith('next-step')
    expect(box.checked).toBe(true)
  })
})
