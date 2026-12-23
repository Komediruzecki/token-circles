/**
 * TwofaChallenge — the second login step: one code swaps the challenge cookie for a session.
 * Success reloads (the app re-checks /auth/me); a wrong code keeps the form and is marked at the
 * code field; the recovery toggle switches what the field accepts and posts the same endpoint.
 * Against the real client: only the network is answered here.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SIGN_IN_MESSAGES as SAY } from '../../../../shared/signInSchema'

let host: HTMLDivElement
let dispose: (() => void) | undefined
const requests: { url: string; body: unknown }[] = []
let verifyResponse: () => Promise<Response> = () => Promise.resolve(json({ id: 1 }))
let reloads = 0

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

async function mount() {
  vi.resetModules()
  vi.doMock('../../core/apiFetch', () => ({
    apiFetch: (url: string, init?: RequestInit) => {
      requests.push({
        url,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      })
      return verifyResponse()
    },
  }))
  const { default: TwofaChallenge } = await import('../TwofaChallenge')
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <TwofaChallenge />, host)
  await flush()
}

const flush = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

const codeInput = () => host.querySelector<HTMLInputElement>('[data-test-id="twofa-code"]')!
const notice = () => host.querySelector('[data-test-id="twofa-error"]')!.textContent ?? ''
const describedBy = (el: HTMLElement): string[] =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? `(missing #${id})`)
const submit = () => host.querySelector<HTMLButtonElement>('[data-test-id="twofa-submit"]')!

async function enterAndSubmit(code: string) {
  const input = codeInput()
  input.focus()
  input.value = code
  input.dispatchEvent(new Event('input', { bubbles: true }))
  submit().click()
  await flush()
}

beforeEach(() => {
  requests.length = 0
  reloads = 0
  verifyResponse = () => Promise.resolve(json({ id: 1 }))
  vi.stubGlobal('location', {
    reload: () => (reloads += 1),
    href: 'https://app.example.com/',
  } as unknown as Location)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('verifying', () => {
  it('has the cursor in the code field as the step shows, after the password page', async () => {
    await mount()
    expect(document.activeElement).toBe(codeInput())
  })

  it('posts the code to /api/auth/2fa/verify and reloads on success', async () => {
    await mount()
    await enterAndSubmit('123456')

    expect(requests).toHaveLength(1)
    expect(requests[0]!.url).toBe('/api/auth/2fa/verify')
    expect(requests[0]!.body).toEqual({ code: '123456' })
    await vi.waitFor(() => {
      expect(reloads).toBe(1)
    })
  })

  it('signs in with a code pasted as "123 456": no maxlength cuts it to "123 45"', async () => {
    await mount()
    const input = codeInput()
    expect(input.hasAttribute('maxlength')).toBe(false)
    const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & {
      clipboardData: { getData: () => string }
    }
    event.clipboardData = { getData: () => '123 456' }
    input.dispatchEvent(event)
    submit().click()
    await flush()
    expect(requests[0]!.body).toEqual({ code: '123456' })
  })

  it('keeps the form and marks the code the Worker does not take', async () => {
    verifyResponse = () =>
      Promise.resolve(
        json({ error: SAY.secondFactorRefused, fields: { code: SAY.secondFactorRefused } }, 401)
      )
    await mount()
    await enterAndSubmit('000000')

    expect(reloads).toBe(0)
    expect(codeInput().getAttribute('aria-invalid')).toBe('true')
    expect(describedBy(codeInput())).toEqual([SAY.secondFactorRefused])
    expect(document.activeElement).toBe(codeInput())
    expect(notice()).toBe('')
  })

  it('refuses to submit an empty code without a network call, and says which code', async () => {
    await mount()
    submit().click()
    await flush()
    expect(requests).toHaveLength(0)
    expect(describedBy(codeInput())).toEqual([SAY.appCode])
    expect(document.activeElement).toBe(codeInput())
  })

  it('says an expired sign-in in the notice, not at the code', async () => {
    verifyResponse = () =>
      Promise.resolve(json({ error: 'Sign-in expired. Enter your password again.' }, 401))
    await mount()
    await enterAndSubmit('123456')

    expect(notice()).toBe('Sign-in expired. Enter your password again.')
    expect(codeInput().getAttribute('aria-invalid')).toBeNull()
  })

  it('says when to try again once the limit is reached, with the code unmarked', async () => {
    verifyResponse = () =>
      Promise.resolve(json({ error: 'Too many attempts. Please try again in 40 seconds.' }, 429))
    await mount()
    await enterAndSubmit('123456')

    expect(notice()).toBe('Too many attempts. Please try again in 40 seconds.')
    expect(codeInput().getAttribute('aria-invalid')).toBeNull()
  })

  it('labels the code field for the kind of code it takes', async () => {
    await mount()
    const label = () => host.querySelector(`label[for="${codeInput().id}"]`)?.textContent
    expect(label()).toBe('Authentication code')
    host.querySelector<HTMLElement>('[data-test-id="twofa-use-recovery"]')!.click()
    await flush()
    expect(label()).toBe('Recovery code')
  })
})

describe('recovery fallback', () => {
  it('switches the field to recovery format and posts the recovery code', async () => {
    await mount()
    host.querySelector<HTMLElement>('[data-test-id="twofa-use-recovery"]')!.click()
    await flush()
    await enterAndSubmit('ABCDE-FGHIJ')

    expect(requests[0]!.body).toEqual({ code: 'ABCDE-FGHIJ' })
    await vi.waitFor(() => {
      expect(reloads).toBe(1)
    })
  })

  it('the recovery and back controls are real buttons, reachable by keyboard', async () => {
    // The recovery path is the only way in for someone whose phone is gone; an onClick-only
    // <a> with no href is invisible to the tab order and to assistive tech.
    const onBack = vi.fn()
    vi.resetModules()
    vi.doMock('../../core/apiFetch', () => ({ apiFetch: () => verifyResponse() }))
    const { default: TwofaChallenge } = await import('../TwofaChallenge')
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <TwofaChallenge onBack={onBack} />, host)
    await flush()

    const recovery = host.querySelector<HTMLElement>('[data-test-id="twofa-use-recovery"]')!
    const back = host.querySelector<HTMLElement>('[data-test-id="twofa-back"]')!
    expect(recovery.tagName).toBe('BUTTON')
    expect(back.tagName).toBe('BUTTON')
    recovery.focus()
    expect(document.activeElement).toBe(recovery)
  })
})

describe('backing out', () => {
  it('strips the ?twofa=1 marker so a reload does not reopen a dead challenge', async () => {
    const replaced: string[] = []
    vi.stubGlobal('location', {
      reload: () => (reloads += 1),
      href: 'https://app.example.com/?twofa=1',
    } as unknown as Location)
    vi.stubGlobal('history', {
      replaceState: (_s: unknown, _t: string, url: string) => replaced.push(url),
    } as unknown as History)

    const onBack = vi.fn()
    vi.resetModules()
    vi.doMock('../../core/apiFetch', () => ({ apiFetch: () => verifyResponse() }))
    const { default: TwofaChallenge } = await import('../TwofaChallenge')
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <TwofaChallenge onBack={onBack} />, host)
    await flush()

    host.querySelector<HTMLElement>('[data-test-id="twofa-back"]')!.click()
    await flush()
    expect(onBack).toHaveBeenCalled()
    expect(replaced.some((u) => !u.includes('twofa'))).toBe(true)
  })
})
