/**
 * The Remembered tab when its list does not come: the error stands alone, never beside "Nothing
 * remembered yet", and Retry asks again. The tab itself is measured in tests/remembered.spec.ts.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as Api from '../../../core/api'

const get = vi.fn()
vi.mock('../../../core/api', async (original) => ({
  ...(await original<typeof Api>()),
  apiHouseholdGet: (url: string) => get(url),
}))
vi.mock('../../../core/pageVisibility', () => ({
  refetchOnActive: (_page: string, track: () => void, run: () => void) => {
    track()
    run()
  },
}))

const { default: Remembered } = await import('../Remembered')

let dispose = () => {}
afterEach(() => {
  dispose()
  document.body.innerHTML = ''
  get.mockReset()
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('a list that did not load', () => {
  it('shows the error alone, and Retry loads it', async () => {
    get.mockRejectedValueOnce(new Error('offline'))
    const host = document.body.appendChild(document.createElement('div'))
    dispose = render(() => <Remembered categories={[]} />, host)
    await settle()
    expect(host.querySelector('[data-test-id="remembered-error"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="remembered-empty"]')).toBeNull()
    expect(host.textContent).not.toContain('Nothing remembered yet')

    get.mockResolvedValueOnce([])
    host.querySelector<HTMLButtonElement>('[data-test-id="remembered-error"] button')!.click()
    await settle()
    await settle()
    expect(host.querySelector('[data-test-id="remembered-error"]')).toBeNull()
    expect(host.textContent).toContain('Nothing remembered yet')
  })
})

describe('the Categories tour', () => {
  it('brings the Categories view back when a step points into it', async () => {
    get.mockResolvedValue([])
    const { default: CategoriesRedesign } = await import('../CategoriesRedesign')
    const spotlight = await import('../../../core/spotlightStore')
    const host = document.body.appendChild(document.createElement('div'))
    dispose = render(() => <CategoriesRedesign />, host)
    await settle()
    host.querySelector<HTMLButtonElement>('[data-test-id="view-remembered"]')!.click()
    await settle()
    expect(
      host.querySelector('[data-test-id="view-remembered"]')!.getAttribute('aria-pressed')
    ).toBe('true')
    spotlight.setTourSteps([
      { targetSelector: '[data-tour="categories-add"]', title: 'Add', content: '' } as never,
    ])
    spotlight.setSpotlightStep(0)
    spotlight.setSpotlightActive(true)
    await settle()
    expect(
      host.querySelector('[data-test-id="view-categories"]')!.getAttribute('aria-pressed')
    ).toBe('true')
    spotlight.setSpotlightActive(false)
  })
})
