/**
 * The guidance cards' import, offline (round 3 of #894, finding 10; the code predates the PR). The
 * Dashboard's savings gauge and the circles load shared/guidance/cards on demand. Offline before the
 * chunk came, its import rejects: handled, so the band and the cards wait for a connection and the
 * app never takes it for a page that could not load.
 *
 * From the review's probe.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { facts, words } from '../../core/__tests__/guidanceFixtures'
import type { GuidanceView } from '../../core/guidance'

vi.mock('../../../../shared/guidance/cards', () => {
  throw new TypeError(
    'Failed to fetch dynamically imported module: https://app.example.invalid/assets/cards-Sample.js'
  )
})

vi.mock('../../core/guidanceAnswers', () => ({ saveAnswers: vi.fn() }))
vi.mock('../../core/guidance', () => ({ takeAnswers: vi.fn() }))

const unhandled: unknown[] = []
const onUnhandled = (reason: unknown) => {
  unhandled.push(reason)
}

afterEach(() => {
  process.off('unhandledRejection', onUnhandled)
  document.body.replaceChildren()
})

describe('the savings gauge offline, its cards chunk missing', () => {
  it('leaves no import rejection unhandled', async () => {
    process.on('unhandledRejection', onUnhandled)
    const { default: SavingsGauge } = await import('../Dashboard/SavingsGauge')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const view = {
      profileId: 1,
      facts: facts(),
      words,
      gate: true,
      region: { region: 'EU27', reason: 'fallback', via: null },
      inputs: { profileId: 1, answers: {}, withdrawalRatePct: 4, currency: 'EUR', holdings: 0 },
    } as unknown as GuidanceView
    const dispose = render(() => <SavingsGauge view={view} />, host)
    await new Promise((done) => setTimeout(done, 50))
    dispose()
    expect(unhandled).toEqual([])
  })
})
