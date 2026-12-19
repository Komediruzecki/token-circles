/**
 * The crash screen's Details, where the clipboard is refused (round 3 of #894, finding 9): its Log
 * gets the same cutting as Copy details, so no address in anything it shows keeps its query.
 *
 * Every value here is invented. From the review's probe.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let host: HTMLDivElement
let dispose: (() => void) | undefined
const writeText = vi.fn(async (_text: string) => {})

const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label)

beforeEach(() => {
  writeText.mockReset()
  writeText.mockRejectedValue(new DOMException('Not allowed', 'NotAllowedError'))
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
  history.replaceState(null, '', '/#dashboard')
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  history.replaceState(null, '', '/')
})

describe('Details to copy by hand', () => {
  it('leaves the query out of everything it shows, the Log included', async () => {
    function Failing(): never {
      throw new Error(
        'API Response Validation failed for /dashboard?month=12&year=2026&search=Sample%20rent'
      )
    }
    vi.resetModules()
    const { ErrorBoundary } = await import('../ErrorBoundary')
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <ErrorBoundary>
          <Failing />
        </ErrorBoundary>
      ),
      host
    )
    button('Copy details')!.click()
    await vi.waitFor(() => {
      expect(document.querySelector('[data-test-id="crash-details"]')).not.toBeNull()
    })
    const shown = document.querySelector('[data-test-id="crash-details"]')?.textContent ?? ''
    const logPart = shown.slice(shown.indexOf('Log:'))
    expect(logPart.startsWith('Log:'), 'Details shows its Log').toBe(true)
    expect(shown).not.toContain('search=Sample')
    expect(shown).not.toContain('month=12')
  })
})
