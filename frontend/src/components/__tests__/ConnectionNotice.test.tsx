/**
 * ConnectionNotice: the one offline indicator, in the words of what the connection is for.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetConnectivityForTest,
  __setConnectivityForTest,
  installConnectivity,
} from '../../core/connectivity'
import ConnectionNotice, { BACK_ONLINE, BACK_ONLINE_MS, connectionWords } from '../ConnectionNotice'
import type { NoticeContext } from '../ConnectionNotice'

let online = true
let answers = true
let dispose: (() => void) | undefined
let host: HTMLDivElement

beforeEach(() => {
  __resetConnectivityForTest()
  online = true
  answers = true
  __setConnectivityForTest({ online: () => online, probe: async () => answers })
  installConnectivity()
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.useRealTimers()
  __resetConnectivityForTest()
})

function mount(where: NoticeContext) {
  dispose = render(() => <ConnectionNotice where={where} />, host)
}

const notice = () => host.querySelector('[data-test-id="connection-notice"]')

async function settle() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve()
}

describe('connectionWords', () => {
  it('says what a signed-in account, signing in and a local device each need', () => {
    expect(connectionWords('offline', 'account')).toBe(
      "You're offline. Connect to the internet to reach your account."
    )
    expect(connectionWords('offline', 'sign-in')).toBe(
      "You're offline. Connect to the internet to sign in."
    )
    expect(connectionWords('offline', 'device')).toBe(
      "You're offline. Your data on this device still works."
    )
    expect(connectionWords('unreachable', 'account')).toBe(
      "Can't reach Token Circles. Check your connection to reach your account."
    )
    expect(connectionWords('online', 'account')).toBeNull()
  })
})

describe('ConnectionNotice', () => {
  it('says nothing while the connection works', () => {
    mount('account')
    expect(notice()).toBeNull()
  })

  it('appears when the browser goes offline, in the words for the screen', () => {
    mount('sign-in')
    online = false
    window.dispatchEvent(new Event('offline'))

    expect(notice()?.textContent).toBe("You're offline. Connect to the internet to sign in.")
    expect(host.querySelector('[role="status"]')).not.toBeNull()
  })

  it('says it cannot reach Token Circles when online with nothing answering', async () => {
    mount('account')
    answers = false
    window.dispatchEvent(new Event('online'))
    await settle()

    expect(notice()?.getAttribute('data-state')).toBe('unreachable')
    expect(notice()?.textContent).toContain("Can't reach Token Circles.")
  })

  it('says it is back online for a moment, then goes', async () => {
    mount('account')
    online = false
    window.dispatchEvent(new Event('offline'))
    vi.useFakeTimers()

    online = true
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(0)
    expect(notice()?.textContent).toBe(BACK_ONLINE)

    await vi.advanceTimersByTimeAsync(BACK_ONLINE_MS)
    expect(notice()).toBeNull()
  })
})
