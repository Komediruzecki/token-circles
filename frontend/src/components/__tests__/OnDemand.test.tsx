/**
 * OnDemand: a part in a chunk of its own. A chunk that does not load goes to the root boundary
 * (the crash screen), unless the part is optional: a notice the screen does without draws nothing.
 */
import { ErrorBoundary, lazy } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type * as BootRecovery from '../../core/bootRecovery'

const recover = vi.fn(() => false)
vi.mock('../../core/bootRecovery', async (actual) => ({
  ...(await actual<typeof BootRecovery>()),
  recoverFromChunkError: recover,
}))

const { OnDemand } = await import('../OnDemand')

const chunkGone = () =>
  new TypeError('Failed to fetch dynamically imported module: https://x/assets/Notice-1.js')

/** Renders `optional` parts inside a root boundary; answers the host and what reached the root. */
function draw(load: () => Promise<{ default: () => Element }>, optional: boolean) {
  const Part = lazy(load)
  const reachedRoot: unknown[] = []
  const host = document.createElement('div')
  const dispose = render(
    () => (
      <ErrorBoundary
        fallback={(err: unknown) => {
          reachedRoot.push(err)
          return <p data-test-id="crash">Crashed</p>
        }}
      >
        <p data-test-id="page">Page</p>
        <OnDemand optional={optional}>
          <Part />
        </OnDemand>
      </ErrorBoundary>
    ),
    host
  )
  return { host, reachedRoot, dispose }
}

describe('OnDemand', () => {
  afterEach(() => {
    recover.mockClear()
  })

  it('hands a chunk that does not load to the reload, then to the root boundary', async () => {
    const { host, reachedRoot, dispose } = draw(() => Promise.reject(chunkGone()), false)
    await vi.waitFor(() => {
      expect(reachedRoot).toHaveLength(1)
    })
    expect(recover).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-test-id="crash"]')).not.toBeNull()
    dispose()
  })

  it('draws nothing for an optional part whose chunk does not load, and the page stays', async () => {
    const { host, reachedRoot, dispose } = draw(() => Promise.reject(chunkGone()), true)
    await vi.waitFor(() => {
      expect(recover).toHaveBeenCalledTimes(1)
    })
    expect(reachedRoot).toEqual([])
    expect(host.querySelector('[data-test-id="page"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="crash"]')).toBeNull()
    dispose()
  })

  it('passes any other error of an optional part on to the root boundary', async () => {
    const broken = new Error('render bug')
    const { reachedRoot, dispose } = draw(() => Promise.reject(broken), true)
    await vi.waitFor(() => {
      expect(reachedRoot).toEqual([broken])
    })
    dispose()
  })

  it('draws an optional part whose chunk loads', async () => {
    const Notice = () => <p data-test-id="notice">Example data</p>
    const { host, dispose } = draw(
      () => Promise.resolve({ default: Notice as unknown as () => Element }),
      true
    )
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="notice"]')).not.toBeNull()
    })
    dispose()
  })
})
