/** The offer of a passkey is made once, on the start after a sign-in, and only where one can be made. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { markPasskeyNudgeAfterLogin, offersPasskey } from '../passkeyNudge'

function withPasskeys(): void {
  vi.stubGlobal('PublicKeyCredential', vi.fn())
  Object.defineProperty(window.navigator, 'credentials', { value: {}, configurable: true })
}

beforeEach(() => {
  sessionStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window.navigator, 'credentials')
})

describe('offersPasskey', () => {
  it('says yes once after a sign-in, and no on every other start', () => {
    withPasskeys()
    expect(offersPasskey()).toBe(false)
    markPasskeyNudgeAfterLogin()
    expect(offersPasskey()).toBe(true)
    expect(offersPasskey()).toBe(false)
  })

  it('says no where the device has none, and does not ask again later', () => {
    markPasskeyNudgeAfterLogin()
    expect(offersPasskey()).toBe(false)
    withPasskeys()
    expect(offersPasskey()).toBe(false)
  })
})
