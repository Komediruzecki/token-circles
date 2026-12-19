/**
 * The passkey nudge loads the WebAuthn ceremonies once it shows (PasskeyNudge.tsx). When that code
 * can't load at the tap (offline on a first visit, with no service worker to hand it over), the
 * nudge says so and stays, and nothing is left unhandled: the app takes an unhandled rejection of an
 * import for a page that could not load, and covers itself with that screen.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))

vi.mock('../../core/api', () => ({ toast }))
vi.mock('../../core/apiFetch', () => ({
  apiFetch: vi.fn(() => Promise.resolve(new Response(JSON.stringify({ passkeys: [] })))),
}))
vi.mock('../../core/orbitAdd', () => ({ orbitAddOpen: () => false }))
vi.mock('../../core/passkeyNudge', () => ({
  consumePasskeyNudge: () => true,
  passkeysSupported: () => true,
}))
vi.mock('../../core/webauthn', () => {
  throw new TypeError('Failed to fetch dynamically imported module: /src/core/webauthn.ts')
})

let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('the passkey nudge, when the code that adds a passkey cannot load', () => {
  it('says what to do, stays, and leaves no rejection unhandled', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    const unhandled: unknown[] = []
    const note = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', note)
    try {
      const { default: PasskeyNudge } = await import('../PasskeyNudge')
      const host = document.createElement('div')
      document.body.appendChild(host)
      dispose = render(() => <PasskeyNudge />, host)
      await vi.waitFor(() => {
        expect(host.querySelector('[data-test-id="passkey-nudge-add"]')).not.toBeNull()
      })

      host.querySelector<HTMLButtonElement>('[data-test-id="passkey-nudge-add"]')!.click()
      await vi.waitFor(() => {
        expect(toast).toHaveBeenCalledWith(
          "Adding a passkey needs a connection. Try again once you're back online.",
          'error'
        )
      })
      await new Promise((done) => setTimeout(done, 50))
      expect(host.querySelector('[data-test-id="passkey-nudge"]')).not.toBeNull()
    } finally {
      process.off('unhandledRejection', note)
    }
    expect(unhandled.map(String)).toEqual([])
  })
})
