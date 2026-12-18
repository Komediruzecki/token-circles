/**
 * The loan payment parts load on demand (LoanPaymentAction, the bill editor's BillEditorLoanRow),
 * each inside LoanLazyPart. A chunk that does not load, offline after an update for one, is handed
 * to bootRecovery for its one reload and the part draws nothing: the page around it stays, where
 * the root crash screen would otherwise take the app's place. Any other error still goes on.
 */
import { ErrorBoundary, lazy } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoanLazyPart } from '../LoanLazyPart'

const recover = vi.fn((_err: unknown) => false)
vi.mock('../../../core/bootRecovery', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  recoverFromChunkError: (err: unknown) => recover(err),
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  recover.mockClear()
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((res) => setTimeout(res, 0))
}

describe('a loan payment part whose chunk does not load', () => {
  it('draws nothing, hands the error to bootRecovery, and leaves the page around it', async () => {
    // The picker's chunk is gone, as it is offline when the install did not bring it.
    const Gone = lazy(() =>
      Promise.reject(
        new TypeError('Failed to fetch dynamically imported module: /assets/LoanPaymentPicker-X.js')
      )
    )
    const root = vi.fn()
    dispose = render(
      () => (
        <ErrorBoundary
          fallback={(err: unknown) => {
            root(err)
            return <p data-test-id="crash">crash</p>
          }}
        >
          <div data-test-id="around">
            <p>The drawer</p>
            <LoanLazyPart>
              <Gone />
            </LoanLazyPart>
          </div>
        </ErrorBoundary>
      ),
      host
    )
    await settle()
    expect(host.querySelector('[data-test-id="around"]')?.textContent).toBe('The drawer')
    expect(host.querySelector('[data-test-id="crash"]')).toBeNull()
    expect(root).not.toHaveBeenCalled()
    expect(recover).toHaveBeenCalledTimes(1)
    expect(String(recover.mock.calls[0]?.[0])).toMatch(
      /Failed to fetch dynamically imported module/
    )
  })

  it('holds a placeholder while the part loads, so nothing below it moves', async () => {
    let arrive!: (m: { default: () => Element }) => void
    const Slow = lazy(() => new Promise<{ default: () => Element }>((res) => (arrive = res)))
    dispose = render(
      () => (
        <LoanLazyPart placeholder="slot">
          <Slow />
        </LoanLazyPart>
      ),
      host
    )
    await settle()
    expect(host.querySelector('[data-test-id="loan-lazy-placeholder"]')?.className).toBe('slot')
    const done = document.createElement('button')
    done.textContent = 'This is a loan payment'
    arrive({ default: () => done })
    await settle()
    expect(host.querySelector('[data-test-id="loan-lazy-placeholder"]')).toBeNull()
    expect(host.textContent).toBe('This is a loan payment')
  })

  it('lets any other error go on', async () => {
    const Broken = () => {
      throw new Error('a bug, not a missing chunk')
    }
    const root = vi.fn()
    dispose = render(
      () => (
        <ErrorBoundary
          fallback={(err: unknown) => {
            root(err)
            return <p data-test-id="crash">crash</p>
          }}
        >
          <LoanLazyPart>
            <Broken />
          </LoanLazyPart>
        </ErrorBoundary>
      ),
      host
    )
    await settle()
    expect(host.querySelector('[data-test-id="crash"]')).not.toBeNull()
    expect(String(root.mock.calls[0]?.[0])).toMatch(/a bug, not a missing chunk/)
  })
})
