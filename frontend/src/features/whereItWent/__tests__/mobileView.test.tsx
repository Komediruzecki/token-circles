import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { createCardStore } from '../createCard'
import { MobileView } from '../mobile/MobileView'

let dispose: (() => void) | undefined
let host: HTMLDivElement | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
  sessionStorage.clear()
})

function mountMobile(initialPeriod: 'month' | 'year' | 'both' = 'month') {
  let store!: ReturnType<typeof createCardStore>
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => {
    store = createCardStore({ period: initialPeriod })
    return (
      <MobileView
        store={store}
        playing={false}
        setPlaying={() => undefined}
        reducedMotion={true}
        setReducedMotion={() => undefined}
      />
    )
  }, host)
  return { root: host, store }
}

describe('MobileView phone interactions and modal hygiene', () => {
  it('shows one Share button at rest with no inline export or period controls', () => {
    const { root } = mountMobile('month')
    expect(root.querySelector('[data-test-id="wiw-share-btn"]')?.textContent).toBe('Share card')
    expect(root.querySelector('[data-test-id="wiw-export-png"]')).toBeNull()
    expect(root.querySelector('[data-test-id="wiw-period-month"]')).toBeNull()
    expect(root.querySelectorAll('[aria-modal="true"]')).toHaveLength(0)
  })

  it('focuses wiw-amount-housing synchronously in the same tick when tapping wiw-key-housing', () => {
    const { root } = mountMobile('month')
    const housingKey = root.querySelector<HTMLButtonElement>('[data-test-id="wiw-key-housing"]')!
    expect(housingKey).toBeTruthy()
    housingKey.click()

    const housingInput = root.querySelector<HTMLInputElement>(
      '[data-test-id="wiw-amount-housing"]'
    )!
    expect(document.activeElement).toBe(housingInput)
    expect(root.querySelectorAll('[aria-modal="true"]')).toHaveLength(1)
  })

  it('adds an unshown group via wiw-key-add -> wiw-add-health', () => {
    const { root } = mountMobile('month')
    root.querySelector<HTMLButtonElement>('[data-test-id="wiw-key-add"]')!.click()
    expect(root.querySelectorAll('[aria-modal="true"]')).toHaveLength(1)

    const addHealth = root.querySelector<HTMLButtonElement>('[data-test-id="wiw-add-health"]')!
    expect(addHealth).toBeTruthy()
    addHealth.click()

    const healthInput = root.querySelector<HTMLInputElement>('[data-test-id="wiw-amount-health"]')!
    expect(document.activeElement).toBe(healthInput)
    expect(root.querySelectorAll('[aria-modal="true"]')).toHaveLength(1)
  })

  it('toggles Kept highlight via aria-pressed and opens Income on Blank', () => {
    const { root, store } = mountMobile('month')
    const keptBtn = root.querySelector<HTMLButtonElement>('[data-test-id="wiw-key-kept"]')!
    expect(keptBtn.getAttribute('aria-pressed')).toBe('false')
    keptBtn.click()
    expect(keptBtn.getAttribute('aria-pressed')).toBe('true')
    keptBtn.click()
    expect(keptBtn.getAttribute('aria-pressed')).toBe('false')

    // Switch to Blank -> main button becomes "Add income" and opens focused wiw-income-input
    store.applyPreset('blank')
    const shareBtn = root.querySelector<HTMLButtonElement>('[data-test-id="wiw-share-btn"]')!
    expect(shareBtn.textContent).toBe('Add income')
    shareBtn.click()

    const incomeInput = root.querySelector<HTMLInputElement>('[data-test-id="wiw-income-input"]')!
    expect(document.activeElement).toBe(incomeInput)
    expect(root.querySelectorAll('[aria-modal="true"]')).toHaveLength(1)
  })

  it('never mounts more than one modal at a time across Options, Share, Add, and Edit', () => {
    const { root } = mountMobile('month')
    root.querySelector<HTMLButtonElement>('[data-test-id="wiw-options-btn"]')!.click()
    expect(root.querySelectorAll('[aria-modal="true"]')).toHaveLength(1)
    expect(root.querySelector('[data-test-id="wiw-period-month"]')).toBeTruthy()
    root.querySelector<HTMLButtonElement>('[data-test-id="wiw-options-sheet-close"]')!.click()
    expect(root.querySelectorAll('[aria-modal="true"]')).toHaveLength(0)

    root.querySelector<HTMLButtonElement>('[data-test-id="wiw-share-btn"]')!.click()
    expect(root.querySelectorAll('[aria-modal="true"]')).toHaveLength(1)
    expect(root.querySelector('[data-test-id="wiw-export-png"]')).toBeTruthy()
    root.querySelector<HTMLButtonElement>('[data-test-id="wiw-share-sheet-close"]')!.click()
    expect(root.querySelectorAll('[aria-modal="true"]')).toHaveLength(0)
  })

  it('keeps focus return after editing an amount, shows Example status, and preserves My numbers across Blank', async () => {
    const { root, store } = mountMobile('month')
    const housingKey = root.querySelector<HTMLButtonElement>('[data-test-id="wiw-key-housing"]')!
    housingKey.click()
    expect(root.textContent).toContain('Example card')

    const housingInput = root.querySelector<HTMLInputElement>(
      '[data-test-id="wiw-amount-housing"]'
    )!
    housingInput.value = '1500'
    housingInput.dispatchEvent(new Event('input', { bubbles: true }))
    expect(store.hasCustomDraft()).toBe(true)

    root.querySelector<HTMLButtonElement>('[data-test-id="wiw-done"]')!.click()
    await Promise.resolve()
    expect(document.activeElement).toBe(
      root.querySelector<HTMLButtonElement>('[data-test-id="wiw-key-housing"]')
    )

    // Blank must keep saved custom draft recoverable and clear its chip once typing begins
    store.applyPreset('blank')
    expect(store.hasCustomDraft()).toBe(true)
    expect(store.activePreset()).toBe('blank')
    store.setIncomeAmount(4000)
    expect(store.activePreset()).toBeNull()
  })
})
