/**
 * The Dashboard's badge strip before its badges are worked out: the streak circle and the badges
 * are skeletons in their own shapes, See all has no count, and neither "0 months" nor "Your first
 * badge lands" is said. After a failed evaluation it says why, never a zero.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as AchievementsStoreModule from '../../../core/achievementsStore'

const store = vi.hoisted(() => ({
  read: null as null | (() => 'waiting' | 'failed' | 'ready'),
  setRead: null as null | ((v: 'waiting' | 'failed' | 'ready') => void),
}))

vi.mock('../../../core/achievementsStore', async (importOriginal) => {
  const actual = await importOriginal<typeof AchievementsStoreModule>()
  const { createSignal: signal } = await import('solid-js')
  const [read, setRead] = signal<'waiting' | 'failed' | 'ready'>('waiting')
  store.read = read
  store.setRead = setRead
  return {
    ...actual,
    badgesRead: () => read(),
    evaluationFailure: () => (read() === 'failed' ? "Couldn't load your numbers." : null),
    unlocks: () => [],
    streak: () => 0,
  }
})

let host: HTMLDivElement
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  store.setRead!('waiting')
})

async function mount() {
  const { default: OverviewBadgeStrip } = await import('../OverviewBadgeStrip')
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <OverviewBadgeStrip onOpenProgress={() => {}} />, host)
  return host.querySelector<HTMLElement>('[data-test-id="badge-rail"]')!
}

describe('the badge strip', () => {
  it('waits in its own shapes until the badges are worked out', async () => {
    const strip = await mount()
    const circle = strip.querySelector('[data-test-id="badge-streak-circle"]')!
    expect(circle.querySelector('[data-figure="waiting"]')).not.toBeNull()
    expect(circle.textContent).toBe('')
    expect(strip.querySelectorAll('[data-test-id="badge-rail-waiting"] [data-figure]').length).toBe(
      12
    )
    expect(strip.textContent).not.toMatch(/0 ?months|first badge|\(0\//)
    expect(strip.querySelector('[data-test-id="badges-see-all"]')!.textContent).toBe('See all')

    store.setRead!('ready')
    expect(circle.textContent).toBe('0months')
    expect(strip.querySelector('[data-test-id="badge-rail-empty"]')!.textContent).toMatch(
      /first badge lands/
    )
    expect(strip.querySelector('[data-test-id="badges-see-all"]')!.textContent).toMatch(
      /\(0\/\d+\)/
    )
    expect(strip.querySelector('[data-figure]')).toBeNull()
  })

  it('says why after a failed evaluation, with no zero and no first-badge sentence', async () => {
    store.setRead!('failed')
    const strip = await mount()
    expect(strip.querySelector('[data-test-id="badge-rail-failed"]')!.textContent).toBe(
      "Couldn't load your numbers."
    )
    expect(strip.querySelector('[data-figure="failed"]')).not.toBeNull()
    expect(strip.textContent).not.toMatch(/\b0\b|first badge/)
  })
})
