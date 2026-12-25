/**
 * Sign-in and sign-up screen layout acceptance matrix across desktop, landscape tablet, landscape
 * phone, and portrait phone viewports (with and without a 65 px captcha box).
 *
 * Local E2E runs without VITE_TURNSTILE_SITE_KEY so tests have no external Cloudflare dependency.
 * To exercise the 65 px captcha box height budget directly in the rendered page, the with-box pass
 * injects a 65 px tall placeholder into `[data-test-id="captcha-slot"]`. The real Turnstile
 * `asking()` fixed bottom-sheet lifecycle is covered in unit tests (`loginScreen.layout.test.tsx`).
 */
import { expect, test } from '@playwright/test'
import { bootApp, openSignIn } from './boot'
import { E2E_BASE } from './e2e-constants'
import type { Page } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

interface ViewportCase {
  name: string
  width: number
  height: number
  isMobile: boolean
  hasTouch: boolean
  zeroScrollNoBox: boolean
  checkSubmitWithBox: boolean
  checkReachFooterByScroll: boolean
}

const VIEWPORTS: readonly ViewportCase[] = [
  {
    name: '1400x730',
    width: 1400,
    height: 730,
    isMobile: false,
    hasTouch: false,
    zeroScrollNoBox: true,
    checkSubmitWithBox: true,
    checkReachFooterByScroll: false,
  },
  {
    name: '1280x720',
    width: 1280,
    height: 720,
    isMobile: false,
    hasTouch: false,
    zeroScrollNoBox: true,
    checkSubmitWithBox: true,
    checkReachFooterByScroll: false,
  },
  {
    name: '915x412',
    width: 915,
    height: 412,
    isMobile: true,
    hasTouch: true,
    zeroScrollNoBox: true,
    checkSubmitWithBox: false,
    checkReachFooterByScroll: false,
  },
  {
    name: '844x390',
    width: 844,
    height: 390,
    isMobile: true,
    hasTouch: true,
    zeroScrollNoBox: false,
    checkSubmitWithBox: false,
    checkReachFooterByScroll: true,
  },
  {
    name: '740x360',
    width: 740,
    height: 360,
    isMobile: true,
    hasTouch: true,
    zeroScrollNoBox: false,
    checkSubmitWithBox: false,
    checkReachFooterByScroll: true,
  },
  {
    name: '667x375',
    width: 667,
    height: 375,
    isMobile: true,
    hasTouch: true,
    zeroScrollNoBox: false,
    checkSubmitWithBox: false,
    checkReachFooterByScroll: true,
  },
  {
    name: '640x360',
    width: 640,
    height: 360,
    isMobile: true,
    hasTouch: true,
    zeroScrollNoBox: false,
    checkSubmitWithBox: false,
    checkReachFooterByScroll: true,
  },
  // A portrait phone with the keyboard up in Chrome or Firefox on iOS: their WKWebView shrinks
  // the layout viewport, which Safari does not, to about 450 px on a 390 x 844 phone.
  {
    name: '390x450-keyboard',
    width: 390,
    height: 450,
    isMobile: true,
    hasTouch: true,
    zeroScrollNoBox: false,
    checkSubmitWithBox: false,
    checkReachFooterByScroll: true,
  },
  {
    name: '390x360-keyboard',
    width: 390,
    height: 360,
    isMobile: true,
    hasTouch: true,
    zeroScrollNoBox: false,
    checkSubmitWithBox: false,
    checkReachFooterByScroll: true,
  },
  {
    name: '360x340-keyboard',
    width: 360,
    height: 340,
    isMobile: true,
    hasTouch: true,
    zeroScrollNoBox: false,
    checkSubmitWithBox: false,
    checkReachFooterByScroll: true,
  },
  {
    name: '360x740',
    width: 360,
    height: 740,
    isMobile: true,
    hasTouch: true,
    zeroScrollNoBox: false,
    checkSubmitWithBox: false,
    checkReachFooterByScroll: true,
  },
  {
    name: '390x844',
    width: 390,
    height: 844,
    isMobile: true,
    hasTouch: true,
    zeroScrollNoBox: false,
    checkSubmitWithBox: false,
    checkReachFooterByScroll: true,
  },
]

type ScreenMode = 'login' | 'register' | 'forgot'

async function setCaptchaBox(page: Page, present: boolean): Promise<void> {
  await page.evaluate((show) => {
    const existing = document.querySelector('[data-test-id="e2e-captcha-box"]')
    if (!show) {
      existing?.remove()
      return
    }
    if (existing) return
    const slot = document.querySelector('[data-test-id="captcha-slot"]')
    if (!slot) throw new Error('captcha-slot not found')
    const target = slot.firstElementChild ?? slot
    const box = document.createElement('div')
    box.setAttribute('data-test-id', 'e2e-captcha-box')
    box.style.height = '65px'
    box.style.width = '300px'
    box.style.minWidth = '300px'
    box.style.margin = '0 auto 8px'
    target.appendChild(box)
  }, present)
}

async function switchMode(page: Page, mode: ScreenMode): Promise<void> {
  if (mode === 'login') return
  if (mode === 'register') {
    await page.getByRole('button', { name: 'Create one', exact: true }).click()
    await expect(page.locator('button[type="submit"]')).toHaveText('Create account')
    return
  }
  await page.getByRole('button', { name: 'Forgot password?', exact: true }).click()
  await expect(page.locator('button[type="submit"]')).toHaveText('Send reset link')
}

async function resetToLogin(page: Page, from: ScreenMode): Promise<void> {
  if (from === 'register') {
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  } else if (from === 'forgot') {
    await page.getByRole('button', { name: 'Back to sign in', exact: true }).click()
  }
  await expect(page.locator('button[type="submit"]')).toHaveText('Sign in')
}

async function assertLayoutInvariants(
  page: Page,
  vp: ViewportCase,
  mode: ScreenMode,
  withBox: boolean
): Promise<void> {
  const label = `${vp.name} ${mode} ${withBox ? 'with-box' : 'no-box'}`
  const metrics = await page.evaluate(() => {
    const screen = document.querySelector<HTMLElement>('[data-test-id="sign-in-screen"]')!
    const card = document.querySelector<HTMLElement>('[data-test-id="sign-in-card"]')!
    const h1 = card.querySelector('h1')!
    const logo = card.querySelector('svg[role="img"]')!
    const submit = card.querySelector<HTMLButtonElement>('button[type="submit"]')!
    const footer = card.querySelector<HTMLElement>('[data-test-id="sign-in-footer"]')!

    screen.scrollTop = 0
    const screenRect = screen.getBoundingClientRect()
    const h1Rect = h1.getBoundingClientRect()
    const logoRect = logo.getBoundingClientRect()
    const submitRect = submit.getBoundingClientRect()
    const scrollDiff = Math.round(screen.scrollHeight - screen.clientHeight)
    const maxScroll = Math.max(0, screen.scrollHeight - screen.clientHeight)

    const isVisible = (el: Element): boolean => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
    }

    const controls = [...card.querySelectorAll<HTMLElement>('button, a, input')].filter(isVisible)
    const aboveZero = controls
      .filter((el) => el.getBoundingClientRect().top < -0.5)
      .map((el) => (el.textContent || el.getAttribute('aria-label') || el.id).trim())

    // Every visible control's vertical span inside screen's scrollable coordinate space.
    const unreachable = controls
      .filter((el) => {
        const r = el.getBoundingClientRect()
        const topInScroll = r.top - screenRect.top + screen.scrollTop
        const bottomInScroll = r.bottom - screenRect.top + screen.scrollTop
        return topInScroll < -0.5 || bottomInScroll > screen.scrollHeight + 1
      })
      .map((el) => (el.textContent || el.getAttribute('aria-label') || el.id).trim())

    const undersized = controls
      .filter((el) => el.getBoundingClientRect().height < 43.5)
      .map(
        (el) =>
          `${(el.textContent || el.getAttribute('aria-label') || el.id).trim()} (${Math.round(el.getBoundingClientRect().height)}px)`
      )

    const inputFonts = [...card.querySelectorAll<HTMLInputElement>('input')]
      .filter(isVisible)
      .map((el) => parseFloat(getComputedStyle(el).fontSize))

    // Scroll to the bottom and verify the footer becomes completely visible inside the viewport.
    screen.scrollTop = maxScroll
    const footerAtBottom = footer.getBoundingClientRect()
    screen.scrollTop = 0

    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      h1Top: Math.round(h1Rect.top),
      logoTop: Math.round(logoRect.top),
      submitBottom: Math.round(submitRect.bottom),
      scrollDiff,
      docScrollWidth: document.scrollingElement!.scrollWidth,
      cardScrollWidth: card.scrollWidth,
      cardClientWidth: card.clientWidth,
      cardDisplay: getComputedStyle(card).display,
      aboveZero,
      unreachable,
      undersized,
      inputFonts,
      footerBottomAtMaxScroll: Math.round(footerAtBottom.bottom),
      footerTopAtMaxScroll: Math.round(footerAtBottom.top),
    }
  })

  // 1. No top clipping at scrollTop = 0.
  expect(metrics.h1Top, `${label}: h1 top >= 0`).toBeGreaterThanOrEqual(0)
  expect(metrics.logoTop, `${label}: logo top >= 0`).toBeGreaterThanOrEqual(0)
  expect(metrics.aboveZero, `${label}: no visible control above y = 0`).toEqual([])

  // 2. Every visible control lies inside the scroll area and is reachable by scrolling.
  expect(metrics.unreachable, `${label}: all visible controls reachable in scroll area`).toEqual([])

  // 3. Viewport scroll and submit-bottom budgets.
  if (!withBox && vp.zeroScrollNoBox) {
    expect(metrics.scrollDiff, `${label}: zero scroll without captcha box`).toBeLessThanOrEqual(0)
  }
  if (withBox && vp.checkSubmitWithBox) {
    expect(
      metrics.submitBottom,
      `${label}: submit button bottom <= innerHeight with 65px box`
    ).toBeLessThanOrEqual(metrics.innerHeight)
  }
  if (vp.checkReachFooterByScroll) {
    expect(
      metrics.footerTopAtMaxScroll,
      `${label}: footer top reachable at max scroll`
    ).toBeGreaterThanOrEqual(0)
    expect(
      metrics.footerBottomAtMaxScroll,
      `${label}: footer bottom reachable at max scroll`
    ).toBeLessThanOrEqual(metrics.innerHeight + 1)
  }

  // 4. Touch / narrow target and input font-size floors.
  if (vp.hasTouch || vp.width <= 768) {
    expect(metrics.undersized, `${label}: all interactive controls >= 44px tall`).toEqual([])
  }
  if (vp.hasTouch) {
    for (const fontSize of metrics.inputFonts) {
      expect(fontSize, `${label}: touch input font size >= 16px`).toBeGreaterThanOrEqual(16)
    }
  }

  // 5. No sideways scroll on document or card; portrait phones (even with software keyboard open
  //    where width > height) and narrow widths under 660 px stay single-column, while real
  //    landscape phones >= 660 px use the two-column grid on sign-in and register.
  if (vp.width < 660) {
    expect(metrics.cardDisplay, `${label}: widths under 660px stay single-column`).not.toBe('grid')
  }
  expect(metrics.docScrollWidth, `${label}: no document sideways scroll`).toBeLessThanOrEqual(
    metrics.innerWidth
  )
  expect(metrics.cardScrollWidth, `${label}: no card sideways scroll`).toBeLessThanOrEqual(
    metrics.cardClientWidth
  )
}

async function assertSignInDomOrderAndFilledButtons(page: Page, vpName: string): Promise<void> {
  const result = await page.evaluate(() => {
    const card = document.querySelector<HTMLElement>('[data-test-id="sign-in-card"]')!
    const byText = (selector: string, text: string) =>
      [...card.querySelectorAll<HTMLElement>(selector)].find(
        (el) => el.textContent?.trim() === text
      ) ?? null

    const google = byText('button', 'Continue with Google')
    const email = card.querySelector<HTMLInputElement>('#login-email')
    const password = card.querySelector<HTMLInputElement>('#login-password')
    const reveal = card.querySelector<HTMLButtonElement>('button[aria-controls="login-password"]')
    const forgot = byText('button', 'Forgot password?')
    const signIn = card.querySelector<HTMLButtonElement>('button[type="submit"]')
    const emailCode = card.querySelector<HTMLButtonElement>('[data-test-id="emailcode-open"]')
    const passkey = card.querySelector<HTMLButtonElement>('[data-test-id="passkey-signin"]')
    const createOne = byText('button', 'Create one')
    const noAccount = card.querySelector<HTMLButtonElement>('[data-test-id="try-no-account"]')
    const footer = card.querySelector<HTMLElement>('[data-test-id="sign-in-footer"]')

    const ordered = [
      ['Continue with Google', google],
      ['email', email],
      ['password', password],
      ['reveal', reveal],
      ['Forgot password?', forgot],
      ['Sign in', signIn],
      ['Email me a code', emailCode],
      ...(passkey ? ([['Use a passkey', passkey]] as const) : []),
      ['Create one', createOne],
      ['Continue with no account', noAccount],
      ['footer', footer],
    ] as const

    const missing = ordered.filter(([, el]) => el === null).map(([name]) => name)
    const outOfOrder: string[] = []
    for (let i = 0; i < ordered.length - 1; i += 1) {
      const a = ordered[i][1]
      const b = ordered[i + 1][1]
      if (a && b && !(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)) {
        outOfOrder.push(`${ordered[i][0]} before ${ordered[i + 1][0]}`)
      }
    }

    // A colour, or the metal's gradient (styles/controls.css).
    const hasFill = (style: CSSStyleDeclaration): boolean => {
      if (style.backgroundImage !== 'none') return true
      const match = /rgba?\(([^)]+)\)/.exec(style.backgroundColor)
      if (!match) return false
      const parts = match[1]
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map(Number)
      const alpha = parts.length > 3 ? parts[3] : 1
      return alpha > 0
    }

    const filledButtons = [...card.querySelectorAll<HTMLButtonElement>('button')]
      .filter((btn) => {
        const r = btn.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && hasFill(getComputedStyle(btn))
      })
      .map((btn) => btn.textContent?.trim() ?? '')

    return {
      missing,
      outOfOrder,
      filledButtons,
      emailCodeText: emailCode?.textContent?.trim() ?? '',
      passkeyText: passkey?.textContent?.trim() ?? null,
    }
  })

  expect(result.missing, `${vpName}: all sign-in controls present`).toEqual([])
  expect(result.outOfOrder, `${vpName}: sign-in DOM order`).toEqual([])
  expect(result.emailCodeText, `${vpName}: email code link label`).toBe('Email me a code')
  if (result.passkeyText !== null) {
    expect(result.passkeyText, `${vpName}: passkey link label`).toBe('Use a passkey')
  }
  expect(result.filledButtons, `${vpName}: Google and Sign in are the only filled buttons`).toEqual(
    ['Continue with Google', 'Sign in']
  )
}

for (const vp of VIEWPORTS) {
  test(`sign-in layout invariants at ${vp.name} across modes and captcha box`, async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.isMobile,
      hasTouch: vp.hasTouch,
      storageState: { cookies: [], origins: [] },
    })
    try {
      await bootApp(context, 'server')
      const page = await context.newPage()
      await openSignIn(page, 'server', E2E_BASE)

      await assertSignInDomOrderAndFilledButtons(page, vp.name)

      for (const mode of ['login', 'register', 'forgot'] as const) {
        await switchMode(page, mode)
        for (const withBox of [false, true]) {
          await setCaptchaBox(page, withBox)
          await assertLayoutInvariants(page, vp, mode, withBox)
        }
        await setCaptchaBox(page, false)
        await resetToLogin(page, mode)
      }

      // Secondary stage (EmailCodeLogin) inherits the non-clipping layout cleanly.
      await page.getByTestId('emailcode-open').click()
      await expect(page.getByTestId('emailcode-email')).toBeVisible()
      await assertLayoutInvariants(page, vp, 'login', false)
    } finally {
      await context.close()
    }
  })
}
