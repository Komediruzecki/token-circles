/**
 * Views: the Dashboard's cards, a switch each, first of all. "Refresh data" is in its three dots, and
 * "Reset to defaults" stands at the end only while something is changed. That word goes with the press, so
 * its answer stands in its place and holds the keyboard's place too.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ALL_WIDGET_IDS, DEFAULT_VISIBLE, widgetsAtDefaults } from '../../../core/dashboardWidgets'
import { newsWaits } from '../../../utils/openSheet'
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

const byId = (id: string) => host!.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const reset = () => byId('dashboard-views-reset')
const note = () => byId('dashboard-views-reset-note')!
const rows = () => [
  ...host!.querySelectorAll<HTMLElement>('[data-test-id^="dashboard-views-row-"]'),
]
const switchOf = (row: HTMLElement) => row.querySelector<HTMLElement>('[role="switch"]')!

function mount(start: string[]) {
  const [visible, setVisible] = createSignal(start)
  const onResetWidgets = vi.fn(() => setVisible([...DEFAULT_VISIBLE]))
  const onToggleWidget = vi.fn((id: string) =>
    setVisible((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  )
  const onRefresh = vi.fn()
  const onClose = vi.fn()
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <HeaderPanel
        kind="views"
        focus="overview"
        onSelectFocus={() => {}}
        onClose={onClose}
        onRefresh={onRefresh}
        visibleWidgets={visible()}
        atDefaults={widgetsAtDefaults(visible(), [])}
        onToggleWidget={onToggleWidget}
        onResetWidgets={onResetWidgets}
      />
    ),
    host
  )
  return { onResetWidgets, onToggleWidget, onRefresh, onClose }
}

const without = (id: string) => DEFAULT_VISIBLE.filter((other) => other !== id)

describe('the cards in Views', () => {
  it('come first, each with a switch named after it', () => {
    mount(without('next-step'))
    expect(rows().map((row) => row.dataset.testId)).toEqual(
      ALL_WIDGET_IDS.map((id) => `dashboard-views-row-${id}`)
    )
    // Past the title's line there is nothing before the first card's switch.
    const controls = [...host!.querySelectorAll('button, select, input')]
    expect(controls.slice(0, 3).map((el) => el.getAttribute('aria-label'))).toEqual([
      'More actions',
      'Close Views',
      null,
    ])
    expect(controls[2]).toBe(switchOf(rows()[0]!))
    for (const row of rows()) {
      const name = switchOf(row).getAttribute('aria-labelledby')!
      expect(document.getElementById(name)?.textContent).toBe(row.textContent)
      expect(row.textContent.length).toBeGreaterThan(4)
    }
  })

  it('are switched by a press anywhere on the row', () => {
    const { onToggleWidget } = mount(without('next-step'))
    const row = rows()[0]!
    expect(row.textContent).toBe('Your next step')
    expect(switchOf(row).getAttribute('aria-checked')).toBe('false')
    row.click()
    expect(onToggleWidget).toHaveBeenCalledTimes(1)
    expect(onToggleWidget).toHaveBeenCalledWith('next-step')
    expect(switchOf(row).getAttribute('aria-checked')).toBe('true')
    switchOf(row).click()
    expect(onToggleWidget).toHaveBeenCalledTimes(2)
    expect(switchOf(row).getAttribute('aria-checked')).toBe('false')
  })

  it('are counted beside the title', () => {
    mount([...DEFAULT_VISIBLE])
    const count = () => host!.querySelector('h2')!.nextElementSibling!.textContent
    expect(count()).toBe(`${DEFAULT_VISIBLE.length} of ${ALL_WIDGET_IDS.length} on`)
    rows()[0]!.click()
    expect(count()).toBe(`${DEFAULT_VISIBLE.length - 1} of ${ALL_WIDGET_IDS.length} on`)
  })
})

describe('news', () => {
  it('waits while Views is open, whose foot it would lie on', () => {
    expect(newsWaits()).toBe(false)
    mount([...DEFAULT_VISIBLE])
    expect(newsWaits()).toBe(true)
  })
})

describe('Refresh data', () => {
  it('is in the three dots, and Escape shuts the menu before the panel', () => {
    const { onRefresh, onClose } = mount([...DEFAULT_VISIBLE])
    expect(byId('dashboard-refresh')).toBeNull()
    byId('dashboard-views-more')!.click()
    expect(byId('dashboard-refresh')!.textContent).toBe('Refresh data')
    byId('dashboard-refresh')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    expect(byId('dashboard-refresh')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    byId('dashboard-views-more')!.click()
    byId('dashboard-refresh')!.click()
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('Reset to defaults in Views', () => {
  it('is not there while nothing is changed', () => {
    mount([...DEFAULT_VISIBLE])
    expect(reset()).toBeNull()
    expect(note().textContent).toBe('')
  })

  it('stands after the last card once one is switched, and goes when it is switched back', () => {
    mount([...DEFAULT_VISIBLE])
    rows()[0]!.click()
    expect(reset()!.textContent).toBe('Reset to defaults')
    const last = switchOf(rows().at(-1)!)
    expect(last.compareDocumentPosition(reset()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    rows()[0]!.click()
    expect(reset()).toBeNull()
    expect(note().textContent).toBe('')
  })

  it('goes with the press, and what it did is said where the keyboard now stands', () => {
    const { onResetWidgets } = mount(without('next-step'))
    reset()!.focus()
    reset()!.click()
    expect(onResetWidgets).toHaveBeenCalledTimes(1)
    expect(reset()).toBeNull()
    expect(note().textContent).toBe('Back to defaults.')
    expect(note().getAttribute('role')).toBe('status')
    expect(document.activeElement).toBe(note())
    expect(switchOf(rows()[0]!).getAttribute('aria-checked')).toBe('true')
    // The next change takes the answer away and brings the word back.
    rows()[1]!.click()
    expect(note().textContent).toBe('')
    expect(reset()).not.toBeNull()
  })
})
