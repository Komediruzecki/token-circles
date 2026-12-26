/**
 * WidgetBoundary: what a widget shows in its place when it fails, and how it comes back.
 */
import { createMemo, createResource, createSignal, Show } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOUSEHOLD_ACCESS, SUMMARY_ONLY } from '../../../../shared/householdAccess'
import { ApiError } from '../../core/apiError'
import { bumpProfileVersion } from '../../core/appStore'
import { SHARED_PROFILE } from '../../core/sharedProfile.messages'
import { rethrow, TotalsOnlyNote, WidgetBoundary } from '../WidgetBoundary'

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

const flush = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
}
const failureBox = () => host.querySelector<HTMLElement>('[data-widget-failure]')

describe('a widget that throws', () => {
  it('shows a plain sentence in its place, never the error', () => {
    const Broken = () => {
      throw new TypeError("Cannot read properties of undefined (reading 'total')")
    }
    dispose = render(
      () => (
        <WidgetBoundary id="sample" title="Sample card">
          <Broken />
        </WidgetBoundary>
      ),
      host
    )
    expect(failureBox()?.dataset.widgetFailure).toBe('broken')
    expect(host.textContent).toContain('Sample card')
    expect(host.textContent).toContain('Something went wrong showing this. Try again.')
    expect(host.textContent).not.toContain('Cannot read properties')
    expect(host.textContent).not.toContain('TypeError')
  })

  it('keeps the first error, not the TypeError that follows it', async () => {
    // A failed read throws where it is read, then again in whatever drew from the value it never
    // got: the cause is the first one. Here the read has failed before the widget mounts, as a
    // section does that appears once its page stops loading.
    const [data] = createResource(async (): Promise<string[]> => {
      throw new ApiError(500, 'D1_ERROR: sample')
    })
    const [mounted, setMounted] = createSignal(false)
    const Reader = () => {
      const view = createMemo(() => ({ rows: data() ?? [] }))
      return <p>{view().rows.length}</p>
    }
    dispose = render(
      () => (
        <WidgetBoundary id="sample" title="Sample card">
          <Show when={mounted()}>
            <Reader />
          </Show>
        </WidgetBoundary>
      ),
      host
    )
    await flush()
    setMounted(true)
    expect(failureBox()?.dataset.widgetFailure).toBe('server')
    expect(host.textContent).toContain("This didn't load. Try again in a moment.")
    expect(host.textContent).not.toContain('D1_ERROR')
  })

  it('mounts the widget afresh on Try again, after its own reload', () => {
    let broken = true
    const onRetry = vi.fn(() => {
      broken = false
    })
    const Flaky = () => {
      if (broken) throw new ApiError(503, 'Service unavailable')
      return <p data-test-id="sample-content">Back again</p>
    }
    dispose = render(
      () => (
        <WidgetBoundary id="sample" title="Sample card" onRetry={onRetry}>
          <Flaky />
        </WidgetBoundary>
      ),
      host
    )
    host.querySelector<HTMLButtonElement>('[data-test-id="widget-retry-sample"]')!.click()
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(failureBox()).toBeNull()
    expect(host.querySelector('[data-test-id="sample-content"]')?.textContent).toBe('Back again')
  })

  it('offers no Try again where trying again cannot help', () => {
    const Refused = () => {
      throw Object.assign(new ApiError(403, HOUSEHOLD_ACCESS.summaryOnly), { code: SUMMARY_ONLY })
    }
    dispose = render(
      () => (
        <WidgetBoundary id="sample" title="Sample card" onRetry={() => {}}>
          <Refused />
        </WidgetBoundary>
      ),
      host
    )
    expect(failureBox()?.dataset.widgetFailure).toBe('totals-only')
    expect(host.textContent).toContain(SHARED_PROFILE.totalsOnly)
    expect(host.textContent).not.toContain('Summary-only')
    expect(host.querySelector('[data-test-id="widget-retry-sample"]')).toBeNull()
  })

  it('mounts the widget afresh on a profile switch', () => {
    let broken = true
    const Flaky = () => {
      if (broken) throw new ApiError(500, 'Internal error')
      return <p data-test-id="sample-content">The new profile's figures</p>
    }
    dispose = render(
      () => (
        <WidgetBoundary id="sample" title="Sample card">
          <Flaky />
        </WidgetBoundary>
      ),
      host
    )
    expect(failureBox()).not.toBeNull()
    broken = false
    bumpProfileVersion()
    expect(failureBox()).toBeNull()
    expect(host.querySelector('[data-test-id="sample-content"]')).not.toBeNull()
  })

  it('reads a widget that rethrows its own failed load', () => {
    dispose = render(
      () => (
        <WidgetBoundary id="sample" title="Sample card">
          {rethrow(new ApiError(404, 'Not found'))}
        </WidgetBoundary>
      ),
      host
    )
    expect(failureBox()?.dataset.widgetFailure).toBe('not-found')
    expect(host.textContent).toContain("This isn't available.")
  })
})

describe('a widget whose page holds its load', () => {
  it('shows the failure while it is set, and the widget once a later load works', () => {
    const [error, setError] = createSignal<unknown>(new ApiError(0, 'Failed to fetch'))
    const onRetry = vi.fn()
    dispose = render(
      () => (
        <WidgetBoundary id="sample" title="Sample card" error={error()} onRetry={onRetry}>
          <p data-test-id="sample-content">Figures</p>
        </WidgetBoundary>
      ),
      host
    )
    expect(failureBox()?.dataset.widgetFailure).toBe('unreachable')
    expect(host.querySelector('[data-test-id="sample-content"]')).toBeNull()
    host.querySelector<HTMLButtonElement>('[data-test-id="widget-retry-sample"]')!.click()
    expect(onRetry).toHaveBeenCalledTimes(1)

    setError(null)
    expect(failureBox()).toBeNull()
    expect(host.querySelector('[data-test-id="sample-content"]')).not.toBeNull()
  })
})

describe('TotalsOnlyNote', () => {
  it('says why the single records are not there, with nothing to try again', () => {
    dispose = render(() => <TotalsOnlyNote id="sample" title="Recent transactions" />, host)
    const note = host.querySelector<HTMLElement>('[data-widget-note="totals-only"]')!
    expect(note.textContent).toContain('Recent transactions')
    expect(note.textContent).toContain(SHARED_PROFILE.totalsOnly)
    expect(host.querySelector('button')).toBeNull()
  })
})
