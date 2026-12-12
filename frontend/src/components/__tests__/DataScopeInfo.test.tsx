/**
 * DataScopeInfo component tests — active indicator dot, excluded category breakdown,
 * one-click include/hide toggle, multi-profile/tag scope rows, and balance-card behavior.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DataScopeInfo from '../DataScopeInfo'
import type { DataScopeSummary } from '../../../../shared/dataScope'

let host: HTMLDivElement
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
})

const SAMPLE_SCOPE: DataScopeSummary = {
  includeExcluded: false,
  excludedCategories: [
    { id: 10, name: 'Other', type: 'expense', income: 0, expense: 2200, total: 2200, count: 4 },
    { id: 11, name: 'Borrowed', type: 'expense', income: 0, expense: 600, total: 600, count: 1 },
  ],
  excludedIncome: 0,
  excludedExpense: 2800,
  excludedCount: 5,
}

describe('DataScopeInfo', () => {
  it('renders plain InfoTip with no active indicator when no exclusions or filters exist', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => <DataScopeInfo text="Sum of expenses" metricKind="expense" testId="scope-tip" />,
      host
    )

    const trigger = host.querySelector<HTMLButtonElement>('[data-test-id="scope-tip"]')!
    expect(trigger).toBeTruthy()
    expect(trigger.getAttribute('data-active')).toBeNull()

    trigger.click()
    const panel = document.querySelector<HTMLElement>('[data-test-id="scope-tip-panel"]')!
    expect(panel.textContent).toContain('Sum of expenses')
    expect(panel.querySelector('[data-test-id="data-scope-details"]')).toBeNull()
  })

  it('shows active dot, excluded categories with sums, and toggles includeExcluded in one click', () => {
    const onToggle = vi.fn()
    host = document.createElement('div')
    document.body.appendChild(host)
    const [inc, setInc] = createSignal(false)
    dispose = render(
      () => (
        <DataScopeInfo
          text="Sum of expenses in March 2026"
          metricKind="expense"
          scope={{ ...SAMPLE_SCOPE, includeExcluded: inc() }}
          profiles={['Personal', 'Joint']}
          tagName="Irchiinnuss"
          onToggleIncludeExcluded={() => {
            onToggle()
            setInc((v) => !v)
          }}
          testId="scope-tip"
        />
      ),
      host
    )

    const trigger = host.querySelector<HTMLButtonElement>('[data-test-id="scope-tip"]')!
    expect(trigger.getAttribute('data-active')).toBe('true')

    trigger.click()
    const panel = document.querySelector<HTMLElement>('[data-test-id="scope-tip-panel"]')!
    expect(panel.textContent).toContain('Profiles: Personal, Joint')
    expect(panel.textContent).toContain('Tag: Irchiinnuss')
    const excludedText = panel.querySelector(
      '[data-test-id="data-scope-excluded-list"]'
    )!.textContent
    expect(excludedText).toContain('Excluded:')
    expect(excludedText).toContain('Other')
    expect(excludedText).toContain('2,200.00')
    expect(excludedText).toContain('Borrowed')
    expect(excludedText).toContain('600.00')

    const toggleBtn = panel.querySelector<HTMLButtonElement>(
      '[data-test-id="data-scope-toggle-excluded"]'
    )!
    expect(toggleBtn.textContent).toBe('Include excluded in this view')
    toggleBtn.click()
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(toggleBtn.textContent).toBe('Hide excluded in this view')
    expect(panel.textContent).toContain('Including excluded:')
  })

  it('hides completely when alwaysShow=false and no scope filter is active', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <DataScopeInfo
          text="Chart scope"
          metricKind="expense"
          alwaysShow={false}
          testId="chart-tip"
        />
      ),
      host
    )
    expect(host.querySelector('[data-test-id="chart-tip"]')).toBeNull()
  })

  it('clarifies on balance cards that account balances always include all categories', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <DataScopeInfo
          text="Sum of all account balances"
          metricKind="balance"
          scope={SAMPLE_SCOPE}
          onToggleIncludeExcluded={() => {}}
          testId="balance-tip"
        />
      ),
      host
    )
    const trigger = host.querySelector<HTMLButtonElement>('[data-test-id="balance-tip"]')!
    expect(trigger.getAttribute('data-active')).toBeNull()
    trigger.click()
    const panel = document.querySelector<HTMLElement>('[data-test-id="balance-tip-panel"]')!
    expect(panel.textContent).toContain('Account balances always include all transactions')
    expect(panel.querySelector('[data-test-id="data-scope-toggle-excluded"]')).toBeNull()
  })

  it('allows keyboard users to Tab into the portalled toggle, activate it, and Tab or Escape back to trigger', async () => {
    const onToggle = vi.fn()
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <DataScopeInfo
          text="Sum of expenses"
          metricKind="expense"
          scope={SAMPLE_SCOPE}
          onToggleIncludeExcluded={onToggle}
          testId="kb-tip"
        />
      ),
      host
    )

    const trigger = host.querySelector<HTMLButtonElement>('[data-test-id="kb-tip"]')!
    trigger.focus()
    const panel = document.querySelector<HTMLElement>('[data-test-id="kb-tip-panel"]')!
    expect(panel).toBeTruthy()

    const toggleBtn = panel.querySelector<HTMLButtonElement>(
      '[data-test-id="data-scope-toggle-excluded"]'
    )!

    // Pressing Tab on the focused trigger enters the portalled interactive panel.
    const tabIn = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    trigger.dispatchEvent(tabIn)
    expect(tabIn.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(toggleBtn)

    // Activating the button works while focus is inside the panel.
    toggleBtn.click()
    expect(onToggle).toHaveBeenCalledTimes(1)

    // Pressing Tab from the last control inside the panel closes it and returns focus to trigger.
    const tabOut = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    toggleBtn.dispatchEvent(tabOut)
    expect(tabOut.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(trigger)
    expect(document.querySelector('[data-test-id="kb-tip-panel"]')).toBeNull()

    // Keyboard activation (click with detail === 0) also moves focus straight into the panel.
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
    await Promise.resolve()
    const reopenedToggle = document.querySelector<HTMLButtonElement>(
      '[data-test-id="data-scope-toggle-excluded"]'
    )!
    expect(document.activeElement).toBe(reopenedToggle)

    // Pressing Escape inside the panel closes it and returns focus to trigger.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(document.querySelector('[data-test-id="kb-tip-panel"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})
