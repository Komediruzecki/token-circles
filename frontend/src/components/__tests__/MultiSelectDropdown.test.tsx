import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MultiSelectDropdown from '../MultiSelectDropdown'
import type { MultiSelectOption } from '../MultiSelectDropdown'

const SAMPLE_OPTIONS: MultiSelectOption[] = [
  { id: 1, label: 'Groceries', color: '#2fb886', group: 'Expense' },
  { id: 2, label: 'Dining', color: '#f0a860', group: 'Expense' },
  { id: 3, label: 'Transport', color: '#6e9bff', group: 'Expense' },
  { id: 4, label: 'Salary', color: '#22c55e', group: 'Income' },
]

describe('MultiSelectDropdown', () => {
  let host: HTMLDivElement
  let dispose: (() => void) | undefined

  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }))
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    dispose?.()
    dispose = undefined
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('toggles multiple selections, updates trigger label and color swatches, and resets via All option', () => {
    const [selected, setSelected] = createSignal<number[]>([])
    dispose = render(
      () => (
        <MultiSelectDropdown
          testId="filter-category"
          ariaLabel="Filter by category"
          allLabel="All categories"
          selectedCountLabel={(n) => `${n} categories`}
          options={SAMPLE_OPTIONS}
          selectedIds={selected()}
          onChange={setSelected}
        />
      ),
      host
    )

    const trigger = host.querySelector<HTMLButtonElement>('[data-test-id="filter-category"]')!
    expect(trigger.textContent).toContain('All categories')
    expect(trigger.getAttribute('data-selected-count')).toBe('0')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    trigger.click()
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const popover = document.body.querySelector('[data-test-id="filter-category-popover"]')
    expect(popover).not.toBeNull()

    // Select Groceries
    const groceries = document.body.querySelector<HTMLButtonElement>(
      '[data-test-id="filter-category-option-1"]'
    )!
    groceries.click()
    expect(selected()).toEqual([1])
    expect(trigger.textContent).toContain('Groceries')
    expect(trigger.getAttribute('data-selected-count')).toBe('1')
    expect(trigger.querySelectorAll('span[style*="background"]').length).toBe(1)

    // Popover stays open for multi-select: also select Salary
    const salary = document.body.querySelector<HTMLButtonElement>(
      '[data-test-id="filter-category-option-4"]'
    )!
    salary.click()
    expect(selected()).toEqual([1, 4])
    expect(trigger.textContent).toContain('2 categories')
    expect(trigger.getAttribute('data-selected-count')).toBe('2')
    expect(trigger.querySelectorAll('span[style*="background"]').length).toBe(2)

    // Reset via All categories row
    const allBtn = document.body.querySelector<HTMLButtonElement>(
      '[data-test-id="filter-category-option-all"]'
    )!
    allBtn.click()
    expect(selected()).toEqual([])
    expect(trigger.textContent).toContain('All categories')
    expect(trigger.getAttribute('data-selected-count')).toBe('0')
  })

  it('auto-enables search when >= 8 options and filters matches cleanly', () => {
    const many: MultiSelectOption[] = Array.from({ length: 9 }, (_, i) => ({
      id: i + 1,
      label: i === 7 ? 'Utilities & Fiber' : `Category ${i + 1}`,
      color: '#6e9bff',
    }))
    const [selected, setSelected] = createSignal<number[]>([])
    dispose = render(
      () => (
        <MultiSelectDropdown
          testId="filter-many"
          ariaLabel="Filter by category"
          allLabel="All categories"
          options={many}
          selectedIds={selected()}
          onChange={setSelected}
        />
      ),
      host
    )

    host.querySelector<HTMLButtonElement>('[data-test-id="filter-many"]')!.click()
    const search = document.body.querySelector<HTMLInputElement>(
      '[data-test-id="filter-many-search"]'
    )!
    expect(search).not.toBeNull()

    search.value = 'fiber'
    search.dispatchEvent(new InputEvent('input', { bubbles: true }))

    const visibleOptions = document.body.querySelectorAll(
      '[data-test-id="filter-many-listbox"] [role="option"]'
    )
    expect(visibleOptions).toHaveLength(1)
    expect(visibleOptions[0]?.textContent).toContain('Utilities & Fiber')
  })

  it('supports keyboard ArrowDown, Enter toggle, and Escape returning focus to trigger', () => {
    const [selected, setSelected] = createSignal<number[]>([])
    dispose = render(
      () => (
        <MultiSelectDropdown
          testId="filter-kb"
          ariaLabel="Filter by category"
          allLabel="All categories"
          options={SAMPLE_OPTIONS}
          selectedIds={selected()}
          onChange={setSelected}
        />
      ),
      host
    )

    const trigger = host.querySelector<HTMLButtonElement>('[data-test-id="filter-kb"]')!
    trigger.focus()
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))

    const popover = document.body.querySelector<HTMLElement>('[data-test-id="filter-kb-popover"]')!
    expect(popover).not.toBeNull()

    // Move from All (0) -> Groceries (1), toggle with Enter
    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(selected()).toEqual([1])

    // Escape closes popover and restores focus to trigger
    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(document.body.querySelector('[data-test-id="filter-kb-popover"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('closes on outside click but stays open when scrolling inside the listbox', () => {
    const [selected, setSelected] = createSignal<number[]>([])
    dispose = render(
      () => (
        <MultiSelectDropdown
          testId="filter-portal"
          ariaLabel="Filter by category"
          allLabel="All categories"
          options={SAMPLE_OPTIONS}
          selectedIds={selected()}
          onChange={setSelected}
        />
      ),
      host
    )

    const trigger = host.querySelector<HTMLButtonElement>('[data-test-id="filter-portal"]')!
    trigger.click()

    const listbox = document.body.querySelector<HTMLElement>(
      '[data-test-id="filter-portal-listbox"]'
    )!
    expect(listbox).not.toBeNull()

    // Scrolling inside the listbox never closes the popover
    listbox.dispatchEvent(new Event('scroll', { bubbles: false }))
    expect(document.body.querySelector('[data-test-id="filter-portal-popover"]')).not.toBeNull()

    // Clicking outside closes the popover
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(document.body.querySelector('[data-test-id="filter-portal-popover"]')).toBeNull()
  })
})
