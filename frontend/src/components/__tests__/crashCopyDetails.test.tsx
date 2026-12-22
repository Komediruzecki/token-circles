/**
 * Copy details on the crash screen: one tap puts everything a crash report needs on the clipboard.
 *
 * A phone has no console, and the crash it shows (maff's "RangeError: Maximum call stack size
 * exceeded" on a phone only) needs its stack to be found. Details shows the stack, but copying it
 * out of a scrolling box on a phone is fiddly. The button copies the error, the stack, the app
 * version, where in the app it happened (the path and the hash route, never a query value, which
 * can hold an amount or a search) and the viewport size.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let host: HTMLDivElement
let dispose: (() => void) | undefined
const writeText = vi.fn(async (_text: string) => {})

function Overflow(): never {
  const error = new RangeError('Maximum call stack size exceeded')
  error.stack = [
    'RangeError: Maximum call stack size exceeded',
    '    at walk (https://app.example.invalid/assets/index-Sample1.js:12:345)',
    '    at walk (https://app.example.invalid/assets/index-Sample1.js:12:345)',
    '    at render (https://app.example.invalid/assets/DashboardRedesign-Sample2.js:3:21)',
  ].join('\n')
  throw error
}

async function crash() {
  vi.resetModules()
  const { ErrorBoundary } = await import('../ErrorBoundary')
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <ErrorBoundary>
        <Overflow />
      </ErrorBoundary>
    ),
    host
  )
}

const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label)

beforeEach(() => {
  writeText.mockClear()
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  })
  history.replaceState(null, '', '/#transactions?account=12&q=Sample%20rent')
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  history.replaceState(null, '', '/')
})

describe('Copy details, the log', () => {
  it('ends with the errors before the crash, with no query and no piece of an answer', async () => {
    vi.resetModules()
    const { ErrorBoundary } = await import('../ErrorBoundary')
    const { createSignal } = await import('solid-js')
    const [broken, setBroken] = createSignal(false)
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => <ErrorBoundary>{broken() ? <Overflow /> : <p>Fine</p>}</ErrorBoundary>,
      host
    )
    // Neither takes over the screen: a request that failed, and an answer that was not JSON.
    const { ApiError } = await import('../../core/apiError')
    const say = (reason: unknown) => {
      const event = new Event('unhandledrejection') as Event & { reason: unknown }
      event.reason = reason
      window.dispatchEvent(event)
    }
    say(new ApiError(500, 'No answer from /api/transactions?search=Sample%20rent'))
    setBroken(true)
    button('Copy details')!.click()
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1)
    })
    const copied = writeText.mock.calls[0][0]
    const log = copied.slice(copied.indexOf('Log:'))
    expect(log).toMatch(/^Log:\n\[[^\]]+\] Unhandled: .*No answer from \/api\/transactions\n/)
    expect(log).toContain('Render error: RangeError: Maximum call stack size exceeded')
    expect(copied).not.toContain('Sample%20rent')
  })
})

describe('Copy details', () => {
  it('copies the error, the stack, the version, the route without its query and the viewport', async () => {
    await crash()
    const copy = button('Copy details')
    expect(copy, 'the crash screen offers Copy details').toBeDefined()
    copy!.click()

    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1)
    })
    const copied = writeText.mock.calls[0][0]
    expect(copied).toContain('RangeError: Maximum call stack size exceeded')
    expect(copied).toContain('at walk (https://app.example.invalid/assets/index-Sample1.js:12:345)')
    expect(copied).toContain('at render (')
    expect(copied).toMatch(/Version: \S+/)
    expect(copied).toContain('Route: /#transactions')
    expect(copied).not.toContain('account=12')
    expect(copied).not.toContain('rent')
    expect(copied).not.toContain('?')
    expect(copied).toContain('Viewport: 390 x 844')
  })

  it('says it copied, so a person knows the tap worked', async () => {
    await crash()
    button('Copy details')!.click()
    await vi.waitFor(() => {
      expect(button('Copied')).toBeDefined()
    })
  })

  it('shows the details to copy by hand where the browser refuses the clipboard', async () => {
    writeText.mockRejectedValueOnce(new DOMException('Not allowed', 'NotAllowedError'))
    await crash()
    button('Copy details')!.click()

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain("Couldn't copy. Select the details below.")
    })
    expect(document.querySelector('[data-test-id="crash-details"]')?.textContent).toContain(
      'Maximum call stack size exceeded'
    )
  })
})

describe('Copy details, with addresses and answers in the error', () => {
  it('cuts the query from every address in the error line and the stack, keeping line and column', async () => {
    vi.resetModules()
    const { withoutQueries } = await import('../ErrorBoundary')
    expect(
      withoutQueries(
        'Error: API Response Validation failed for /dashboard?month=12&year=2026&tagId=4'
      )
    ).toBe('Error: API Response Validation failed for /dashboard')
    expect(
      withoutQueries(
        'at load (https://app.example.invalid/assets/index-Sample1.js?v=2026-12:12:345)'
      )
    ).toBe('at load (https://app.example.invalid/assets/index-Sample1.js:12:345)')
    expect(withoutQueries('Why did this fail?')).toBe('Why did this fail?')
  })

  it('leaves out the answer a JSON parse error quotes', async () => {
    function BadAnswer(): never {
      throw new SyntaxError('Unexpected token \'S\', "Sample rent 1200 EUR"... is not valid JSON')
    }
    vi.resetModules()
    const { ErrorBoundary } = await import('../ErrorBoundary')
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <ErrorBoundary>
          <BadAnswer />
        </ErrorBoundary>
      ),
      host
    )
    button('Copy details')!.click()
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1)
    })
    const copied = writeText.mock.calls[0][0]
    expect(copied).toContain('SyntaxError')
    expect(copied).not.toContain('1200')
    expect(copied).not.toContain('Sample rent')
  })

  it('shows the same fields to copy by hand where the clipboard is refused', async () => {
    writeText.mockRejectedValueOnce(new DOMException('Not allowed', 'NotAllowedError'))
    await crash()
    button('Copy details')!.click()
    await vi.waitFor(() => {
      expect(document.querySelector('[data-test-id="crash-details"]')).not.toBeNull()
    })
    const shown = document.querySelector('[data-test-id="crash-details"]')?.textContent ?? ''
    expect(shown).toMatch(/Version: \S+/)
    expect(shown).toContain('Route: /#transactions')
    expect(shown).toContain('Viewport: 390 x 844')
    expect(shown).not.toContain('account=12')
  })
})
