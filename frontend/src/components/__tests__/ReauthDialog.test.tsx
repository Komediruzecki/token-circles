/**
 * "Is it you?" (ReauthDialog): the one dialog that asks who it is before the account changes. A
 * passkey first and the password under it, or a code by email for an account with neither; a proof
 * that does not hold is said in the dialog, which stays open; Cancel and Escape answer no.
 */
import { createRoot } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REAUTH_REFUSED, REAUTH_WORDS } from '../../../../shared/reauth'
import { SIGN_IN_MESSAGES } from '../../../../shared/signInSchema'
import type { ReauthMethod } from '../../../../shared/reauth'

const EMAIL = 'maya@example.com'
const { requests, answers, question } = vi.hoisted(() => ({
  requests: [] as { url: string; body: Record<string, unknown> | undefined }[],
  answers: { next: [] as (() => Response)[] },
  question: { now: null as unknown },
}))
vi.mock('../../core/apiFetch', () => ({
  API_ORIGIN: '',
  apiFetch: (url: string, init?: RequestInit) => {
    requests.push({ url, body: init?.body ? JSON.parse(init.body as string) : undefined })
    if (url === '/api/auth/reauth/options') {
      return Promise.resolve(json({ challenge: 'Y2hhbGxlbmdl', allowCredentials: [{ id: 'MQ' }] }))
    }
    return Promise.resolve(answers.next.length > 0 ? answers.next.shift()!() : json({ ok: true }))
  },
}))
vi.mock('../../core/reauth', () => ({ reauthQuestion: () => question.now }))

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
const refused = (said: { error: string; fields?: object }) => () =>
  json({ ...said, code: REAUTH_REFUSED }, 403)
const WRONG_PASSWORD = refused({
  error: REAUTH_WORDS.password,
  fields: { password: REAUTH_WORDS.password },
})

let host: HTMLDivElement
let dispose: (() => void) | undefined
let settled: boolean[]
/** What the browser's passkey prompt does. */
let prompt: (options: { signal?: AbortSignal }) => Promise<unknown>

const flush = async () => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

async function mount(methods: ReauthMethod[], twoStep = false) {
  question.now = {
    email: EMAIL,
    methods,
    twoStep,
    settle: (proved: boolean) => settled.push(proved),
  }
  const { default: ReauthDialog } = await import('../ReauthDialog')
  dispose = createRoot((off) => {
    render(() => <ReauthDialog />, host)
    return off
  })
  await flush()
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!
const at = (testId: string) =>
  dialog().querySelector<HTMLInputElement>(`[data-test-id="${testId}"]`)
const button = (name: string) =>
  [...dialog().querySelectorAll('button')].find((b) => b.textContent.trim() === name)
const press = async (name: string) => {
  const found = button(name)
  if (!found) throw new Error(`no button "${name}" in: ${dialog().textContent}`)
  found.click()
  await flush()
}

function type(testId: string, value: string) {
  const input = at(testId)!
  input.focus()
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
const said = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ')
const notice = () =>
  [...dialog().querySelectorAll('[role="alert"]')]
    .map((n) => n.textContent)
    .join(' ')
    .trim()
const sent = (url: string) => requests.filter((r) => r.url === url)

beforeEach(() => {
  requests.length = 0
  answers.next = []
  settled = []
  host = document.createElement('div')
  document.body.appendChild(host)
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  prompt = () =>
    Promise.resolve({
      rawId: new TextEncoder().encode('raw').buffer,
      response: {
        clientDataJSON: new TextEncoder().encode('{}').buffer,
        authenticatorData: new TextEncoder().encode('data').buffer,
        signature: new TextEncoder().encode('sig').buffer,
        userHandle: null,
      },
      type: 'public-key',
    })
  Object.defineProperty(window.navigator, 'credentials', {
    configurable: true,
    value: { get: (options: { signal?: AbortSignal }) => prompt(options) },
  })
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('with a password', () => {
  it('is a named dialog a password manager can fill: the address, then the password', async () => {
    await mount(['password'])
    expect(dialog().getAttribute('aria-modal')).toBe('true')
    const title = document.getElementById(dialog().getAttribute('aria-labelledby')!)
    expect(title?.textContent).toBe('Is it you?')
    const form = at('reauth-password')!.closest('form')!
    const name = form.querySelector<HTMLInputElement>('input[autocomplete="username"]')!
    expect(name.value).toBe(EMAIL)
    expect(name.tabIndex).toBe(-1)
    expect(at('reauth-password')!.autocomplete).toBe('current-password')
    expect(at('reauth-password')!.type).toBe('password')
    expect(at('reauth-code')).toBeNull()
  })

  it('proves it, and answers yes', async () => {
    await mount(['password'])
    type('reauth-password', 'the right one')
    await press('Confirm')
    expect(sent('/api/auth/reauth').map((r) => r.body)).toEqual([
      { method: 'password', password: 'the right one' },
    ])
    expect(settled).toEqual([true])
  })

  it('left empty, is marked and not sent', async () => {
    await mount(['password'])
    await press('Confirm')
    expect(said(at('reauth-password')!)).toContain(SIGN_IN_MESSAGES.password)
    expect(requests).toEqual([])
  })

  it('wrong five times, says so each time, and stays open for the right one', async () => {
    await mount(['password'])
    answers.next = Array.from({ length: 5 }, () => WRONG_PASSWORD)
    for (let i = 0; i < 5; i++) {
      type('reauth-password', `wrong ${i}`)
      await press('Confirm')
      expect(said(at('reauth-password')!)).toContain(REAUTH_WORDS.password)
      expect(at('reauth-password')!.value).toBe(`wrong ${i}`)
    }
    expect(settled).toEqual([])
    type('reauth-password', 'the right one')
    await press('Confirm')
    expect(settled).toEqual([true])
  })

  it('says how long to wait at the limit', async () => {
    await mount(['password'])
    answers.next = [
      () => json({ error: 'Too many attempts. Please try again in 15 minutes.' }, 429),
    ]
    type('reauth-password', 'x')
    await press('Confirm')
    expect(notice()).toContain('Too many attempts. Please try again in 15 minutes.')
    expect(settled).toEqual([])
  })

  it('Cancel answers no, and so does Escape', async () => {
    await mount(['password'])
    type('reauth-password', 'half')
    await press('Cancel')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
    expect(settled).toEqual([false, false])
    expect(requests).toEqual([])
  })
})

describe('with two-step on', () => {
  it('asks for the code beside the password, and says which two did not match together', async () => {
    await mount(['password'], true)
    type('reauth-password', 'the password')
    await press('Confirm')
    expect(said(at('reauth-code')!)).toContain(SIGN_IN_MESSAGES.secondFactor)
    expect(requests).toEqual([])
    answers.next = [refused({ error: REAUTH_WORDS.passwordAndCode })]
    type('reauth-code', '123 456')
    await press('Confirm')
    expect(requests.at(-1)!.body).toEqual({
      method: 'password',
      password: 'the password',
      code: '123456',
    })
    expect(notice()).toContain(REAUTH_WORDS.passwordAndCode)
    expect(settled).toEqual([])
  })

  it('shows the code field when the account turned it on after the dialog opened', async () => {
    await mount(['password'])
    answers.next = [
      () =>
        json(
          {
            error: SIGN_IN_MESSAGES.secondFactor,
            fields: { code: SIGN_IN_MESSAGES.secondFactor },
          },
          400
        ),
    ]
    type('reauth-password', 'the password')
    await press('Confirm')
    expect(said(at('reauth-code')!)).toContain(SIGN_IN_MESSAGES.secondFactor)
    expect(at('reauth-password')!.value).toBe('the password')
  })
})

describe('with a passkey', () => {
  it('comes first, with the password under it', async () => {
    await mount(['passkey', 'password'])
    expect([...dialog().querySelectorAll('button')].map((b) => b.textContent.trim())).toEqual([
      '',
      'Use your passkey',
      'Use your password',
      'Cancel',
    ])
    await press('Use your passkey')
    expect(requests.map((r) => r.url)).toEqual(['/api/auth/reauth/options', '/api/auth/reauth'])
    expect(requests[1].body).toMatchObject({ method: 'passkey', response: { rawId: 'cmF3' } })
    expect(settled).toEqual([true])
  })

  it('a prompt that is cancelled leaves the dialog open, with a way on', async () => {
    await mount(['passkey', 'password'])
    prompt = () => Promise.reject(new DOMException('', 'NotAllowedError'))
    await press('Use your passkey')
    expect(notice()).toBe('No passkey was used. Try again, or use your password.')
    expect(settled).toEqual([])
    expect(sent('/api/auth/reauth')).toEqual([])
    await press('Use your password')
    expect(notice()).toBe('')
    type('reauth-password', 'the right one')
    await press('Confirm')
    expect(settled).toEqual([true])
  })

  it('without a password, says what else there is', async () => {
    await mount(['passkey'])
    expect(button('Use your password')).toBeUndefined()
    prompt = () => Promise.reject(new DOMException('', 'NotAllowedError'))
    await press('Use your passkey')
    expect(notice()).toBe('No passkey was used. Try again, or sign out and in again.')
  })

  it('a challenge that ran out while the prompt was open is said, and the next try gets a new one', async () => {
    await mount(['passkey', 'password'])
    answers.next = [refused({ error: REAUTH_WORDS.passkey })]
    await press('Use your passkey')
    expect(notice()).toBe(REAUTH_WORDS.passkey)
    await press('Use your passkey')
    expect(sent('/api/auth/reauth/options')).toHaveLength(2)
    expect(settled).toEqual([true])
  })

  it('closing the dialog closes the prompt', async () => {
    await mount(['passkey', 'password'])
    let signal: AbortSignal | undefined
    prompt = (options) => {
      signal = options.signal
      return new Promise((_, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('', 'AbortError'))
        })
      })
    }
    await press('Use your passkey')
    expect(button('Waiting for your device…')).toBeDefined()
    await press('Cancel')
    expect(signal?.aborted).toBe(true)
    expect(settled).toEqual([false])
    expect(sent('/api/auth/reauth')).toEqual([])
  })
})

describe('with a code by email', () => {
  it('mails it when asked, to the address it names, and takes it', async () => {
    await mount(['email'])
    expect(dialog().textContent).toContain(EMAIL)
    expect(requests).toEqual([])
    await press('Email me a code')
    expect(sent('/api/auth/reauth/email-code')).toHaveLength(1)
    type('reauth-email-code', '123 456')
    await press('Confirm')
    expect(sent('/api/auth/reauth')[0].body).toEqual({ method: 'email', emailCode: '123456' })
    expect(settled).toEqual([true])
  })

  it('a code that ran out is said at the field, and a new one can be sent', async () => {
    await mount(['email'])
    await press('Email me a code')
    answers.next = [
      refused({
        error: SIGN_IN_MESSAGES.emailCodeRefused,
        fields: { emailCode: SIGN_IN_MESSAGES.emailCodeRefused },
      }),
    ]
    type('reauth-email-code', '123456')
    await press('Confirm')
    expect(said(at('reauth-email-code')!)).toContain(SIGN_IN_MESSAGES.emailCodeRefused)
    await press('Send a new code')
    expect(sent('/api/auth/reauth/email-code')).toHaveLength(2)
    expect(dialog().querySelector('[role="status"]')?.textContent).toContain('new code')
    expect(settled).toEqual([])
  })

  it('says why no code could be sent', async () => {
    await mount(['email'])
    answers.next = [() => json({ error: 'Too many attempts. Please try again in an hour.' }, 429)]
    await press('Email me a code')
    expect(notice()).toBe('Too many attempts. Please try again in an hour.')
    expect(at('reauth-email-code')).toBeNull()
  })

  it('asks for the authenticator code too with two-step on', async () => {
    await mount(['email'], true)
    await press('Email me a code')
    type('reauth-email-code', '123456')
    type('reauth-code', '654321')
    await press('Confirm')
    expect(sent('/api/auth/reauth')[0].body).toEqual({
      method: 'email',
      emailCode: '123456',
      code: '654321',
    })
  })
})
