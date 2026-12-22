import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import NumberField from '../../../components/NumberField'
import { shareOrSave } from '../../../core/shareFile'
import { Builder } from '../builder/Builder'
import { createCardStore } from '../createCard'

let dispose: (() => void) | undefined
let host: HTMLDivElement | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
  sessionStorage.clear()
})

function mount(fn: () => unknown): HTMLDivElement {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(fn as () => never, host)
  return host
}

describe('Builder focus continuity, Next step, undo, NumberField, and shareFile', () => {
  it('keeps the exact same focused input while typing and moves focus synchronously on Next', () => {
    const root = mount(() => {
      const store = createCardStore()
      return <Builder store={store} mobile={false} />
    })

    const housingInput = root.querySelector<HTMLInputElement>(
      '[data-test-id="wiw-amount-housing"]'
    )!
    expect(housingInput).toBeTruthy()
    housingInput.focus()
    expect(document.activeElement).toBe(housingInput)

    for (const val of ['4', '45', '450']) {
      housingInput.value = val
      housingInput.dispatchEvent(new Event('input', { bubbles: true }))
      expect(document.activeElement).toBe(housingInput)
    }

    const nextBtn = root.querySelector<HTMLButtonElement>('[data-test-id="wiw-next"]')!
    nextBtn.click()
    const foodInput = root.querySelector<HTMLInputElement>('[data-test-id="wiw-amount-food"]')!
    expect(document.activeElement).toBe(foodInput)
  })

  it('keeps split-line input focused across every digit and when cleared', () => {
    const root = mount(() => {
      const store = createCardStore()
      return <Builder store={store} mobile={false} />
    })

    // Open collapsible split section and expand Rent split line
    root.querySelector<HTMLButtonElement>('[data-test-id="wiw-split-toggle-housing"]')!.click()
    root.querySelector<HTMLButtonElement>('[data-test-id="wiw-chip-housing:rent"]')!.click()

    const rentInput = root.querySelector<HTMLInputElement>('[data-test-id="wiw-sub-housing:rent"]')!
    expect(rentInput).toBeTruthy()
    rentInput.focus()
    expect(document.activeElement).toBe(rentInput)

    for (const val of ['8', '85', '850', '']) {
      rentInput.value = val
      rentInput.dispatchEvent(new Event('input', { bubbles: true }))
      expect(document.activeElement).toBe(rentInput)
    }
  })

  it('never saves the example on theme/period/currency changes and keeps example on /yr toggle', () => {
    let store!: ReturnType<typeof createCardStore>
    mount(() => {
      store = createCardStore()
      return <Builder store={store} mobile={false} />
    })

    expect(store.isExample()).toBe(true)
    store.setTheme('light')
    store.setPeriod('year')
    store.setDisplay('shares')
    store.setCurrency('USD')
    expect(sessionStorage.getItem('tc-where-it-went')).toBeNull()

    // Toggling /yr on the example must NOT blank the card and must preserve /yr when typing starts.
    store.setIncomePer('year')
    expect(store.isExample()).toBe(true)
    expect(store.primaryLayout().isEmpty).toBe(false)
    store.setIncomeAmount(60_000)
    expect(store.isExample()).toBe(false)
    expect(store.input().income.typed).toEqual({ cents: 6_000_000, per: 'year' })
    expect(sessionStorage.getItem('tc-where-it-went')).not.toBeNull()
  })

  it('uses real button semantics on GroupGrid tiles and lets keyboard focus move across FindField hits', () => {
    const root = mount(() => {
      const store = createCardStore()
      return <Builder store={store} mobile={false} />
    })

    const grid = root.querySelector('[aria-label="Spending groups"][role="group"]')
    expect(grid).toBeTruthy()
    const tile = root.querySelector<HTMLButtonElement>('[data-test-id="wiw-tile-housing"]')!
    expect(tile.tagName).toBe('BUTTON')
    expect(tile.getAttribute('role')).toBeNull()

    const findInput = root.querySelector<HTMLInputElement>(
      'input[aria-label="Find a spending category"]'
    )!
    findInput.focus()
    findInput.value = 'e'
    findInput.dispatchEvent(new Event('input', { bubbles: true }))

    const menu = root.querySelector('[data-test-id="wiw-find-menu"]')!
    expect(menu).toBeTruthy()
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button')]
    expect(buttons.length).toBeGreaterThanOrEqual(2)

    // Moving focus from the search box into the second button inside .findWrap must keep menu open
    findInput.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: buttons[1]! })
    )
    buttons[1]!.focus()
    expect(root.querySelector('[data-test-id="wiw-find-menu"]')).toBeTruthy()
    expect(document.activeElement).toBe(buttons[1])

    // Moving focus outside .findWrap closes the menu cleanly
    buttons[1]!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: tile }))
    expect(root.querySelector('[data-test-id="wiw-find-menu"]')).toBeNull()
  })

  it('supports NumberField inputMode, enterKeyHint, and onEnter callback', () => {
    const onEnter = vi.fn()
    const onChange = vi.fn()
    const root = mount(() => (
      <NumberField
        value={null}
        emptyValue={null}
        inputMode="decimal"
        enterKeyHint="next"
        onEnter={onEnter}
        onChange={onChange}
      />
    ))
    const input = root.querySelector('input')!
    expect(input.getAttribute('inputmode')).toBe('decimal')
    expect(input.getAttribute('enterkeyhint')).toBe('next')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onEnter).toHaveBeenCalledTimes(1)
  })

  it('passes the blob mime type through shareOrSave', async () => {
    let sharedFile: File | undefined
    const origShare = Object.getOwnPropertyDescriptor(window.navigator, 'share')
    const origCanShare = Object.getOwnPropertyDescriptor(window.navigator, 'canShare')
    Object.defineProperty(window.navigator, 'canShare', {
      configurable: true,
      value: () => true,
    })
    Object.defineProperty(window.navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        sharedFile = data.files?.[0]
      },
    })
    try {
      const blob = new Blob(['GIF89a'], { type: 'image/gif' })
      const res = await shareOrSave(blob, 'card.gif', { title: 'Where It Went', text: 'Card' })
      expect(res).toBe('shared')
      expect(sharedFile?.type).toBe('image/gif')
      expect(sharedFile?.name).toBe('card.gif')
    } finally {
      if (origShare) Object.defineProperty(window.navigator, 'share', origShare)
      else delete (window.navigator as Partial<Navigator>).share
      if (origCanShare) Object.defineProperty(window.navigator, 'canShare', origCanShare)
      else delete (window.navigator as Partial<Navigator>).canShare
    }
  })
})
