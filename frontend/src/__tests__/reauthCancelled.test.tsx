/**
 * "Is it you?" cancelled (core/reauth.ts): every screen that can meet the question steps back as if
 * its button had not been pressed. No toast, what was typed stays, and the button works again.
 *
 * And where there was nothing to ask with, the screen says the Worker's own sentence.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REAUTH_REQUIRED } from '../../../shared/reauth'
import { cancelledByPerson } from '../core/reauth'
import type { Component } from 'solid-js'

const { toasts, state, requests } = vi.hoisted(() => ({
  toasts: [] as string[],
  requests: [] as string[],
  /** What a request that changes the account meets. */
  state: { guarded: 'cancelled' as 'cancelled' | 'refused', twoStep: false },
}))

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

vi.mock('../core/apiFetch', () => ({
  API_ORIGIN: '',
  apiFetch: async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method !== 'GET') {
      requests.push(`${method} ${url}`)
      if (state.guarded === 'refused') return json(REAUTH_REQUIRED, 403)
      throw cancelledByPerson()
    }
    if (url === '/api/auth/2fa/status') {
      return json({ enabled: state.twoStep, recoveryCodesLeft: 7 })
    }
    if (url === '/api/auth/passkeys') {
      return json({ passkeys: [{ id: 'k1', name: 'Laptop', backed_up: 0 }] })
    }
    if (url === '/api/auth/sessions') return json({ sessions: [] })
    if (url === '/api/account/api-tokens') return json({ tokens: [] })
    return json([])
  },
}))
vi.mock('../core/api', async (original) => ({
  ...(await original<object>()),
  toast: (message: string) => toasts.push(message),
}))
vi.mock('../core/confirmStore', () => ({ showConfirm: () => Promise.resolve(true) }))

let host: HTMLDivElement
let dispose: (() => void) | undefined
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

async function mount(load: () => Promise<Component>) {
  const Screen = await load()
  dispose = render(() => <Screen />, host)
  await settle()
}
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent.trim() === name)!
const type = (input: HTMLInputElement, value: string) => {
  input.focus()
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  toasts.length = 0
  requests.length = 0
  state.guarded = 'cancelled'
  state.twoStep = false
  host = document.createElement('div')
  document.body.appendChild(host)
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
  Object.defineProperty(window.navigator, 'credentials', { configurable: true, value: {} })
})
afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})

const SCREENS: {
  name: string
  load: () => Promise<Component>
  /** Press the button; returns it, and what the person typed that has to stay. */
  press: () => { button: () => HTMLButtonElement; typed?: () => string }
  request: string
  before?: () => void
}[] = [
  {
    name: 'adding a passkey',
    load: async () => (await import('../components/PasskeySettings')).default,
    press: () => ({ button: () => button('Add a passkey') }),
    request: 'POST /api/auth/passkeys/register/options',
  },
  {
    name: 'removing a passkey',
    load: async () => (await import('../components/PasskeySettings')).default,
    press: () => ({ button: () => button('Remove') }),
    request: 'DELETE /api/auth/passkeys/k1',
  },
  {
    name: 'setting two-step up',
    load: async () => (await import('../components/TwofaSettings')).default,
    press: () => ({ button: () => button('Enable two-factor authentication') }),
    request: 'POST /api/auth/2fa/setup',
  },
  {
    name: 'turning two-step off',
    load: async () => (await import('../components/TwofaSettings')).default,
    before: () => {
      state.twoStep = true
    },
    press: () => ({ button: () => button('Disable…') }),
    request: 'POST /api/auth/2fa/disable',
  },
  {
    name: 'signing out everywhere',
    load: async () => (await import('../components/SignedInDevices')).default,
    press: () => ({ button: () => button('Sign out on all devices') }),
    request: 'POST /api/auth/logout-all',
  },
  {
    name: 'deleting the account',
    load: async () => (await import('../components/AccountDeletion')).default,
    press: () => {
      button('Delete account').click()
      const field = () => host.querySelector<HTMLInputElement>('input[type="text"]')!
      type(field(), 'delete')
      return { button: () => button('Delete forever'), typed: () => field().value }
    },
    request: 'DELETE /api/account',
  },
  {
    name: 'making an API token',
    load: async () => (await import('../features/ApiAccess')).default,
    press: () => {
      const field = () => host.querySelector<HTMLInputElement>('input[type="text"]')!
      type(field(), 'Sheet sync')
      return { button: () => button('Create token'), typed: () => field().value }
    },
    request: 'POST /api/account/api-tokens',
  },
]

describe.each(SCREENS)('$name', ({ load, press, request, before }) => {
  it('steps back without a word when the question is cancelled', async () => {
    before?.()
    await mount(load)
    const pressed = press()
    const typed = pressed.typed?.()
    pressed.button().click()
    await settle()
    expect(requests).toEqual([request])
    expect(toasts).toEqual([])
    expect(pressed.button().disabled).toBe(false)
    expect(pressed.typed?.()).toBe(typed)
  })

  it('says the sentence of the Worker when there was nothing to ask with', async () => {
    before?.()
    state.guarded = 'refused'
    await mount(load)
    press().button().click()
    await settle()
    expect(toasts).toEqual(['Sign in again to do this.'])
  })
})

describe('a form of the kit', () => {
  it('steps back too: nothing marked, nothing said, and its value stays', async () => {
    const { createAccountEmailForm } = await import('../features/notificationsForm')
    const saved: unknown[] = []
    const form = createAccountEmailForm({
      current: () => 'maya@example.com',
      onSaved: (answer) => saved.push(answer),
    })
    form.set('email', 'maya.new@example.com')
    await form.submit()
    expect(requests).toEqual(['PUT /api/notifications/settings'])
    expect([form.notice(), form.error('email'), form.submitting()]).toEqual([
      undefined,
      undefined,
      false,
    ])
    expect(form.values.email).toBe('maya.new@example.com')
    expect(saved).toEqual([])
    expect(toasts).toEqual([])

    state.guarded = 'refused'
    await form.submit()
    expect(form.notice()).toBe('Sign in again to do this.')
  })
})
