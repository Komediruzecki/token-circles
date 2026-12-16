/**
 * Sign-in and sign-up screen layout, control order, mode visibility, required test ids, and
 * Turnstile bottom-sheet lifecycle.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import captchaCss from '../CaptchaCheck.module.css?raw'
import screenCss from '../LoginScreen.module.css?raw'
import { historySettled } from './historySettled'
import type * as TurnstileModule from '../Turnstile'

interface RenderedWidget {
  id: string
  el: HTMLElement
  opts: Record<string, unknown>
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
let passkeys = true
let answers: Record<string, () => Response>

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const settle = async () => {
  for (let i = 0; i < 8; i += 1) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

async function mountScreen(options: { hash?: string; turnstile?: boolean; mode?: string } = {}) {
  vi.resetModules()
  if (options.mode !== undefined) vi.stubEnv('MODE', options.mode)
  if (options.turnstile) vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'test-site-key')
  else vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '')

  vi.doMock('../../core/apiFetch', () => ({
    apiFetch: (url: string) => {
      const answer = answers[url]
      if (!answer) throw new Error(`nothing answers ${url} here`)
      return Promise.resolve(answer())
    },
  }))

  if (!options.turnstile) {
    vi.doMock('../Turnstile', async () => ({
      ...(await vi.importActual<typeof TurnstileModule>('../Turnstile')),
      default: () => null,
      turnstileEnabled: false,
    }))
  } else {
    vi.doUnmock('../Turnstile')
  }

  vi.doMock('../../core/webauthn', () => ({
    conditionalMediationAvailable: () => Promise.resolve(false),
    markPasskeyNudgeAfterLogin: () => undefined,
    passkeysSupported: () => passkeys,
    signInWithPasskey: () => Promise.resolve({ ok: false, error: 'x', aborted: true }),
  }))
  vi.doMock('../../core/appVersion', () => ({ displayVersion: () => '9.9.9' }))
  vi.doMock('../../core/storage/storageFactory', () => ({
    getStorageMode: () => 'self-hosted',
    setStorageMode: () => undefined,
  }))
  vi.doMock('../SupportContact', () => ({ default: () => null }))
  vi.doMock('../EmailCodeLogin', () => ({ default: () => null }))
  vi.doMock('../TwofaChallenge', () => ({ default: () => null }))

  if (options.hash !== undefined) {
    window.location.hash = options.hash
    ;(await import('../../core/emailVerification')).consumeEmailVerifyRedirect()
  }

  const { default: LoginScreen } = await import('../LoginScreen')
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <LoginScreen />, host)
  await settle()
}

function button(text: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
  if (!found) throw new Error(`no button "${text}"`)
  return found
}

function findButton(text: string): HTMLButtonElement | undefined {
  return [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
}

function expectInOrder(elements: (Element | null)[]) {
  for (let i = 0; i < elements.length; i += 1) {
    expect(elements[i], `element at index ${i}`).not.toBeNull()
  }
  for (let i = 0; i < elements.length - 1; i += 1) {
    const pos = elements[i]!.compareDocumentPosition(elements[i + 1]!)
    expect(pos & Node.DOCUMENT_POSITION_FOLLOWING, `index ${i} before ${i + 1}`).toBeTruthy()
  }
}

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  passkeys = true
  answers = {}
  vi.stubGlobal('location', {
    reload: () => undefined,
    href: 'https://app.example.test/',
    pathname: '/',
    search: '',
    hash: '',
  } as unknown as Location)
})

afterEach(async () => {
  dispose?.()
  dispose = undefined
  host?.remove()
  delete window.turnstile
  await historySettled()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('sign-in control order and button roles', () => {
  it('renders sign-in controls in the expected DOM order with Google and Sign in as the only filled buttons', async () => {
    await mountScreen()

    const logo = host.querySelector('svg[role="img"]')
    const heading = host.querySelector('h1')
    const google = button('Continue with Google')
    const divider = [...host.querySelectorAll('div')].find(
      (el) => el.textContent?.trim() === 'or use email'
    )
    const email = host.querySelector<HTMLInputElement>('[data-test-id="login-email"]')
    const password = host.querySelector<HTMLInputElement>('[data-test-id="login-password"]')
    const reveal = host.querySelector<HTMLButtonElement>('button[aria-controls="login-password"]')
    const forgot = button('Forgot password?')
    const captchaSlot = host.querySelector('[data-test-id="captcha-slot"]')
    const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]')
    const emailCode = host.querySelector<HTMLButtonElement>('[data-test-id="emailcode-open"]')
    const passkey = host.querySelector<HTMLButtonElement>('[data-test-id="passkey-signin"]')
    const passkeyError = host.querySelector('[data-test-id="passkey-error"]')
    const createOne = button('Create one')
    const noAccount = host.querySelector<HTMLButtonElement>('[data-test-id="try-no-account"]')
    const footer = host.querySelector('[data-test-id="sign-in-footer"]')

    expect(google.querySelector('svg')).not.toBeNull()
    expect(email?.id).toBe('login-email')
    expect(password?.id).toBe('login-password')
    expect(emailCode?.textContent?.trim()).toBe('Email me a code')
    expect(passkey?.textContent?.trim()).toBe('Use a passkey')

    expectInOrder([
      logo,
      heading,
      google,
      divider ?? null,
      email,
      password,
      reveal,
      forgot,
      captchaSlot,
      submit,
      emailCode,
      passkey,
      passkeyError,
      createOne,
      noAccount,
      footer,
    ])

    const filledButtons = [...host.querySelectorAll('button')].filter((b) =>
      /(?:btn-primary|btn-secondary)/.test(b.className)
    )
    expect(filledButtons).toEqual([google, submit])

    // Text-link buttons carry no filled button class.
    for (const link of [forgot, emailCode!, passkey!, createOne, noAccount!]) {
      expect(link.className).not.toMatch(/(?:btn-primary|btn-secondary)/)
    }
  })

  it('hides the passkey link when passkeys are unsupported', async () => {
    passkeys = false
    await mountScreen()

    expect(host.querySelector('[data-test-id="emailcode-open"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="passkey-signin"]')).toBeNull()
  })
})

describe('mode visibility', () => {
  it('register keeps Google first and hides email code, passkey, forgot, and no-account links', async () => {
    await mountScreen()
    button('Create one').click()
    await settle()

    const google = button('Continue with Google')
    const email = host.querySelector('[data-test-id="login-email"]')
    const password = host.querySelector('[data-test-id="login-password"]')
    const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]')
    const signInLink = button('Sign in')

    expect(submit?.textContent?.trim()).toBe('Create account')
    expectInOrder([google, email, password, submit, signInLink])

    expect(host.querySelector('[data-test-id="emailcode-open"]')).toBeNull()
    expect(host.querySelector('[data-test-id="passkey-signin"]')).toBeNull()
    expect(host.querySelector('[data-test-id="try-no-account"]')).toBeNull()
    expect(findButton('Forgot password?')).toBeUndefined()
    expect(host.textContent).toContain('Already have an account?')
  })

  it('forgot hides Google, divider, password, link row, and no-account link', async () => {
    await mountScreen()
    button('Forgot password?').click()
    await settle()

    expect(findButton('Continue with Google')).toBeUndefined()
    expect(host.textContent).not.toContain('or use email')
    expect(host.querySelector('[data-test-id="login-password"]')).toBeNull()
    expect(host.querySelector('[data-test-id="emailcode-open"]')).toBeNull()
    expect(host.querySelector('[data-test-id="passkey-signin"]')).toBeNull()
    expect(host.querySelector('[data-test-id="try-no-account"]')).toBeNull()
    expect(host.querySelector('[data-test-id="login-email"]')).not.toBeNull()
    expect(host.querySelector('button[type="submit"]')?.textContent?.trim()).toBe('Send reset link')
    expect(findButton('Back to sign in')).toBeDefined()
  })

  it('confirm hides Google, divider, password, link row, and no-account link', async () => {
    await mountScreen({ hash: '#everified_error=expired' })
    expect(host.querySelector('[data-test-id="link-problem"]')).not.toBeNull()

    host.querySelector<HTMLButtonElement>('[data-test-id="link-problem-resend"]')!.click()
    await settle()

    expect(findButton('Continue with Google')).toBeUndefined()
    expect(host.textContent).not.toContain('or use email')
    expect(host.querySelector('[data-test-id="login-password"]')).toBeNull()
    expect(host.querySelector('[data-test-id="emailcode-open"]')).toBeNull()
    expect(host.querySelector('[data-test-id="passkey-signin"]')).toBeNull()
    expect(host.querySelector('[data-test-id="try-no-account"]')).toBeNull()
    expect(host.querySelector('[data-test-id="login-email"]')).not.toBeNull()
    expect(host.querySelector('button[type="submit"]')?.textContent?.trim()).toBe(
      'Send the link again'
    )
    expect(findButton('Back to sign in')).toBeDefined()
  })

  it('keeps required alert and notice test ids intact across refusals and reset notices', async () => {
    answers['/api/auth/login'] = () => json({ error: 'Invalid email or password' }, 401)
    answers['/api/auth/forgot-password'] = () => json({ ok: true })
    await mountScreen()

    const email = host.querySelector<HTMLInputElement>('[data-test-id="login-email"]')!
    const password = host.querySelector<HTMLInputElement>('[data-test-id="login-password"]')!
    email.value = 'reader@example.test'
    email.dispatchEvent(new Event('input', { bubbles: true }))
    password.value = 'not-a-real-password'
    password.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector('form')!.requestSubmit()
    await settle()

    expect(host.querySelector('[data-test-id="login-error"]')?.textContent).not.toBe('')
    expect(host.querySelector('[data-test-id="send-confirm-link"]')).not.toBeNull()

    button('Forgot password?').click()
    await settle()
    host.querySelector('form')!.requestSubmit()
    await settle()

    expect(host.querySelector('[data-test-id="auth-notice"]')?.textContent).toContain(
      'a reset link is on its way'
    )
  })
})

describe('Turnstile bottom sheet when asking', () => {
  it('promotes the persistent wrapper to a fixed bottom sheet without remounting the Turnstile container', async () => {
    const widgets: RenderedWidget[] = []
    const appendSpy = vi.spyOn(document.head, 'appendChild').mockImplementation(((node: Node) => {
      if (node instanceof HTMLScriptElement && node.src.includes('challenges.cloudflare.com')) {
        queueMicrotask(() => {
          window.turnstile = {
            render: (el: HTMLElement, opts: Record<string, unknown>) => {
              const id = `widget-${widgets.length + 1}`
              widgets.push({ id, el, opts })
              return id
            },
            reset: () => undefined,
            remove: () => undefined,
          }
          node.onload?.(new Event('load'))
        })
      }
      return node
    }) as typeof document.head.appendChild)

    try {
      await mountScreen({ turnstile: true })
      await vi.waitFor(() => {
        expect(widgets).toHaveLength(1)
      })

      const widget = widgets[0]!
      expect(widget.opts.appearance).toBe('interaction-only')
      expect(widget.opts.size).toBe('flexible')

      const slot = host.querySelector<HTMLElement>('[data-test-id="captcha-slot"]')!
      const hint = host.querySelector<HTMLElement>('[data-test-id="captcha-hint"]')!

      // Before asking: non-sheet state, no heading, hint visually hidden and out of flow.
      expect(slot.getAttribute('data-asking')).toBeNull()
      expect(host.querySelector('[data-test-id="captcha-sheet-heading"]')).toBeNull()
      expect(hint.textContent).toBe('')
      expect(hint.style.position).toBe('absolute')

      // Transition to asking: same Turnstile container stays mounted inside the bottom sheet.
      ;(widget.opts['before-interactive-callback'] as () => void)()
      await settle()

      expect(widgets).toHaveLength(1)
      expect(widget.el.isConnected).toBe(true)
      expect(slot.contains(widget.el)).toBe(true)
      expect(slot.getAttribute('data-asking')).toBe('true')
      expect(slot.getAttribute('role')).toBe('region')
      expect(slot.className).toMatch(/bottomSheet/)
      expect(host.querySelector('[data-test-id="captcha-sheet-heading"]')?.textContent).toBe(
        'Verify you are human'
      )
      expect(host.querySelector('[data-test-id="captcha-hint"]')).toBe(hint)
      expect(hint.textContent).toBe('Tick the box above first.')
      expect(hint.style.position).toBe('')

      // Transition back after ticking: same Turnstile container stays mounted, sheet clears.
      ;(widget.opts['after-interactive-callback'] as () => void)()
      await settle()

      expect(widgets).toHaveLength(1)
      expect(widget.el.isConnected).toBe(true)
      expect(slot.getAttribute('data-asking')).toBeNull()
      expect(host.querySelector('[data-test-id="captcha-sheet-heading"]')).toBeNull()
      expect(hint.textContent).toBe('')
      expect(hint.style.position).toBe('absolute')
    } finally {
      appendSpy.mockRestore()
    }
  })
})

describe('sign-in and captcha stylesheet rules', () => {
  it('fixes flex clipping with margin auto, dynamic viewport height, safe-area insets, and responsive breakpoints', () => {
    const screenBlock = screenCss.slice(
      screenCss.indexOf('.screen {'),
      screenCss.indexOf('}', screenCss.indexOf('.screen {')) + 1
    )
    expect(screenBlock).not.toContain('align-items: center')
    expect(screenBlock).toContain('height: 100vh')
    expect(screenBlock).toContain('height: 100dvh')
    expect(screenBlock).toContain('overscroll-behavior: contain')
    expect(screenBlock).toContain('env(safe-area-inset-top')

    const cardBlock = screenCss.slice(
      screenCss.indexOf('.card {'),
      screenCss.indexOf('}', screenCss.indexOf('.card {')) + 1
    )
    expect(cardBlock).toContain('margin: auto')

    expect(screenCss).toContain('@media (max-height: 560px)')
    expect(screenCss).toContain('@media (max-width: 620px)')
    expect(screenCss).toContain(
      '@media (min-width: 660px) and (max-height: 520px) and (orientation: landscape)'
    )
    expect(screenCss).not.toContain('@media (max-height: 520px) and (orientation: landscape)')

    expect(captchaCss).toContain('position: fixed')
    expect(captchaCss).toContain('inset-inline: 0')
    expect(captchaCss).toContain('bottom: 0')
    expect(captchaCss).toContain('bottom: var(--vvb, 0px)')
    expect(captchaCss).toContain('border: 1px solid var(--border-floating)')
    expect(captchaCss).toContain('border-inline: 0')
    expect(captchaCss).toContain('border-bottom: 0')
    expect(captchaCss).toContain('env(safe-area-inset-bottom')
  })
})

describe('sign-in footer version visibility by build mode', () => {
  it('hides the version label in production builds', async () => {
    await mountScreen({ mode: 'production' })

    const footer = host.querySelector('[data-test-id="sign-in-footer"]')
    expect(footer).not.toBeNull()
    expect(footer!.textContent).not.toContain('v9.9.9')
  })

  it.each(['dev', 'development'])('shows the version label in %s builds', async (mode) => {
    await mountScreen({ mode })

    const footer = host.querySelector('[data-test-id="sign-in-footer"]')
    expect(footer).not.toBeNull()
    expect(footer!.textContent).toContain('v9.9.9')
  })
})
