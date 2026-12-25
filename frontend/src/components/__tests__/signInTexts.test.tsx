/**
 * What the app says before somebody is in: the sign-in screen with its forms and steps, "Is it you?",
 * confirming an address, what a link from an email did, and a new password. Each is brought to its
 * states as a person would (__tests__/scenes.tsx).
 *
 * What was put together from pieces reads as it did, each outcome has the words that are its own, and
 * in the test language no plain word is left.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONFIRM_LINK_SIGN_IN } from '../../../../shared/confirmLinkSignIn'
import { REAUTH_MINUTES } from '../../../../shared/reauth'
import { REAUTH_WORDS } from '../../../../shared/reauth.messages'
import {
  PASSWORD_MIN_LENGTH,
  SIGN_IN_MESSAGES,
  SUPPORT_MESSAGE_MAX_LENGTH,
  SUPPORT_MESSAGE_MIN_LENGTH,
} from '../../../../shared/signInSchema'
import { serverNowSays, serverSays } from '../../__tests__/fakeServer'
import {
  byId,
  click,
  controls,
  draw,
  holdTime,
  lines,
  noPlainWordIsLeft,
  one,
  play as playOf,
  press,
  setTheStage,
  settle,
  stage,
  type,
} from '../../__tests__/scenes'
import { markAccessCleared } from '../../core/accessCleared'
import { setIsAuthenticated } from '../../core/appStore'
import { displayVersion } from '../../core/appVersion'
import {
  __resetConnectivityForTest,
  __setConnectivityForTest,
  installConnectivity,
} from '../../core/connectivity'
import { consumeEmailVerifyRedirect, takeEmailVerifyResult } from '../../core/emailVerification'
import { openLanguage } from '../../core/language'
import { toasts } from '../../core/toastStore'
import CheckInbox from '../CheckInbox'
import ConfirmEmailScreen from '../ConfirmEmailScreen'
import EmailCodeLogin from '../EmailCodeLogin'
import FinishSignUp from '../FinishSignUp'
import LoginScreen from '../LoginScreen'
import ReauthDialog from '../ReauthDialog'
import ResetPassword from '../ResetPassword'
import TwofaChallenge from '../TwofaChallenge'
import { VerifyEmailBanner } from '../VerifyEmailBanner'
import type { ReauthMethod } from '../../../../shared/reauth'
import type { Scene } from '../../__tests__/scenes'
import type { ClearedBy, ClearedKind } from '../../core/accessCleared'
import type * as reauth from '../../core/reauth'

vi.mock(
  '../../core/apiFetch',
  async () => (await import('../../__tests__/fakeServer')).apiFetchModule
)
const asked = vi.hoisted(() => ({ question: null as unknown }))
vi.mock('../../core/reauth', async (original) => ({
  ...(await original<typeof reauth>()),
  reauthQuestion: () => asked.question,
}))

const NOW = new Date('2026-11-19T12:00:00Z')
const EMAIL = 'robin@example.com'
const LONG_ENOUGH = 'a long enough one'
const nothing = () => {}
const send = (form = 'form') => click(`${form} button[type="submit"]`)
/** How a request can go wrong, for the words a screen has for each. */
const TROUBLE = [401, 429, 500, 'offline', 'lost', 'breaks'] as const

// ── The sign-in screen ───────────────────────────────────────────────

const LOGIN = 'POST /api/auth/login'
const openSignIn = () => draw(() => <LoginScreen />)
const opened = (fragment: string) => {
  history.replaceState(null, '', `/#${fragment}`)
  consumeEmailVerifyRedirect()
}
const otherForm = () => click('[data-test-id="sign-in-card"] [class*="accountGroup"] button')

async function fillIn({ password = true } = {}) {
  await type('#login-email', EMAIL)
  if (password) await type('#login-password', LONG_ENOUGH)
  await send()
}

const SIGN_IN_SCENES: readonly Scene[] = [
  ['the sign-in form', {}, openSignIn],
  [
    'the sign-in form, sent empty',
    {},
    async () => {
      await openSignIn()
      await send()
    },
  ],
  ...TROUBLE.map((answer): Scene => [
    `the sign-in form, sent: ${answer}`,
    { [LOGIN]: answer },
    async () => {
      await openSignIn()
      await fillIn()
    },
  ]),
  [
    'the sign-in form, on its way',
    { [LOGIN]: 'waits' },
    async () => {
      await openSignIn()
      await fillIn()
    },
  ],
  [
    'the sign-in form, and then the second factor',
    { [LOGIN]: { twofaRequired: true } },
    async () => {
      await openSignIn()
      await fillIn()
    },
  ],
  [
    'the sign-in form, after a refusal the link sent again',
    { [LOGIN]: 401 },
    async () => {
      await openSignIn()
      await fillIn()
      await press('send-confirm-link')
    },
  ],
  ...(
    [
      ['a passkey that does not work', 500],
      ['a passkey, and no connection', 'offline'],
    ] as const
  ).map(([way, answer]): Scene => [
    `the sign-in form, with ${way}`,
    { 'POST /api/auth/passkeys/login/options': answer },
    async () => {
      await openSignIn()
      await press('passkey-signin')
    },
  ]),
  [
    'the form for a new account',
    {},
    async () => {
      await openSignIn()
      await otherForm()
    },
  ],
  [
    'the form for a new account, sent empty',
    {},
    async () => {
      await openSignIn()
      await otherForm()
      await send()
    },
  ],
  [
    'the form for a new account, with an address and a password that will not do',
    {},
    async () => {
      await openSignIn()
      await otherForm()
      await type('#login-email', 'robin')
      await type('#login-password', 'short')
      await send()
    },
  ],
  ...(['waits', {}] as const).map((answer): Scene => [
    `the form for a new account, sent: ${JSON.stringify(answer)}`,
    { 'POST /api/auth/register': answer },
    async () => {
      await openSignIn()
      await otherForm()
      await fillIn()
    },
  ]),
  ...[null, 'waits', {}].map((answer): Scene => [
    `the form for a reset link, sent: ${JSON.stringify(answer)}`,
    { 'POST /api/auth/forgot-password': answer ?? {} },
    async () => {
      history.replaceState(null, '', '/#forgot-password')
      await openSignIn()
      if (answer !== null) await fillIn({ password: false })
    },
  ]),
  ...(['expired', 'used'] as const).map((why): Scene => [
    `the sign-in form, after a link that is ${why}`,
    {},
    async () => {
      opened(`everified_error=${why}`)
      await openSignIn()
    },
  ]),
  [
    'the form for the confirm link',
    {},
    async () => {
      opened('everified_error=expired')
      await openSignIn()
      await press('link-problem-resend')
    },
  ],
  [
    'the sign-in form, with a change of address waiting',
    {},
    async () => {
      opened('everified_error=signin_required&change=1')
      await openSignIn()
    },
  ],
  ...([{ waiting: 'confirm', email: 'k•••@example.com' }, 500] as const).map((answer): Scene => [
    `the sign-in form, with a confirm link waiting: ${JSON.stringify(answer)}`,
    { 'GET /api/auth/email-link': answer },
    async () => {
      opened('everified_error=signin_required')
      await openSignIn()
    },
  ]),
  [
    'the sign-in form, after a reset that removed something',
    {},
    async () => {
      markAccessCleared('reset', ['passkeys', 'two-factor'])
      await openSignIn()
    },
  ],
  [
    'the sign-in form, and then a code by email',
    {},
    async () => {
      await openSignIn()
      await press('emailcode-open')
    },
  ],
]

// ── Its steps ────────────────────────────────────────────────────────

const RESEND = 'POST /api/auth/verify-email/resend'
const checkInbox = () => draw(() => <CheckInbox email={EMAIL} onBack={nothing} />)

const ASK_CODE = 'POST /api/auth/email-code/request'
const CODE = 'POST /api/auth/email-code/verify'
const emailCode = () =>
  draw(() => <EmailCodeLogin email={EMAIL} onBack={nothing} onTwofa={nothing} />)

async function codeSent(code?: string) {
  await emailCode()
  await send()
  if (code === undefined) return
  await type('[data-test-id="emailcode-code"]', code)
  await send()
}

const WAITING = 'GET /api/auth/email-link'
const FOR_ROBIN = { waiting: 'confirm', email: 'r•••@example.com' }
const finish = () => {
  opened('everified_error=signin_required')
  return draw(() => (
    <FinishSignUp onAddress={nothing} onLeave={nothing} onTwofa={nothing} onUnavailable={nothing} />
  ))
}

async function finishWith(password: string) {
  await finish()
  await type('#finish-signup-email', EMAIL)
  await type('#finish-signup-password', password)
  await send()
}

const SECOND = 'POST /api/auth/2fa/verify'

async function secondFactor(way: 'app' | 'recovery', code?: string) {
  await draw(() => <TwofaChallenge onBack={nothing} />)
  if (way === 'recovery') await press('twofa-use-recovery')
  if (code === undefined) return
  await type('[data-test-id="twofa-code"]', code)
  await send()
}

const STEP_SCENES: readonly Scene[] = [
  ['check your inbox', {}, checkInbox],
  ...([{}, 'waits', ...TROUBLE] as const).map((answer): Scene => [
    `check your inbox, the link sent again: ${JSON.stringify(answer)}`,
    { [RESEND]: answer },
    async () => {
      await checkInbox()
      await press('check-inbox-resend')
    },
  ]),

  ['a code by email', {}, emailCode],
  [
    'a code by email, with no address',
    {},
    async () => {
      await emailCode()
      await type('[data-test-id="emailcode-email"]', '')
      await send()
    },
  ],
  ...(['waits', ...TROUBLE] as const).map((answer): Scene => [
    `a code by email, asked for: ${answer}`,
    { [ASK_CODE]: answer },
    async () => {
      await emailCode()
      await send()
    },
  ]),
  ['a code by email, sent', {}, () => codeSent()],
  ['a code by email, left empty', {}, () => codeSent('')],
  ...(['waits', ...TROUBLE] as const).map((answer): Scene => [
    `a code by email, typed: ${answer}`,
    { [CODE]: answer },
    () => codeSent('123456'),
  ]),

  ['a sign-up to finish, being checked', { [WAITING]: 'waits' }, finish],
  ['a sign-up to finish, whose link is gone', { [WAITING]: {} }, finish],
  ['a sign-up to finish', { [WAITING]: FOR_ROBIN }, finish],
  ['a sign-up to finish, left empty', { [WAITING]: FOR_ROBIN }, () => finishWith('')],
  ...(['waits', ...TROUBLE] as const).map((answer): Scene => [
    `a sign-up to finish, sent: ${answer}`,
    { [WAITING]: FOR_ROBIN, [LOGIN]: answer },
    () => finishWith(LONG_ENOUGH),
  ]),

  ...(['app', 'recovery'] as const).flatMap((way): Scene[] => [
    [`a second factor from the ${way}`, {}, () => secondFactor(way)],
    [`a second factor from the ${way}, left empty`, {}, () => secondFactor(way, '')],
    [
      `a second factor from the ${way}, on its way`,
      { [SECOND]: 'waits' },
      () => secondFactor(way, '1'),
    ],
  ]),
  ...TROUBLE.map((answer): Scene => [
    `a second factor, sent: ${answer}`,
    { [SECOND]: answer },
    () => secondFactor('app', '123456'),
  ]),
]

// ── "Is it you?" ─────────────────────────────────────────────────────

const PROOF = 'POST /api/auth/reauth'
const OPTIONS = 'POST /api/auth/reauth/options'
const MAIL_CODE = 'POST /api/auth/reauth/email-code'
const CHALLENGE = { challenge: 'Y2hhbGxlbmdl', allowCredentials: [{ id: 'MQ' }] }
/** What the browser's passkey prompt does. */
let prompt = (): Promise<unknown> => Promise.reject(new DOMException('', 'NotAllowedError'))
const bytes = () => new ArrayBuffer(1)
const passkeyUsed = () =>
  Promise.resolve({
    rawId: bytes(),
    response: {
      clientDataJSON: bytes(),
      authenticatorData: bytes(),
      signature: bytes(),
      userHandle: null,
    },
    type: 'public-key',
  })

async function isItYou(methods: ReauthMethod[], twoStep = false) {
  asked.question = { email: EMAIL, methods, twoStep, settle: nothing }
  await draw(() => <ReauthDialog />)
}

const REAUTH_SCENES: readonly Scene[] = [
  ['is it you: a passkey, or the password', {}, () => isItYou(['passkey', 'password'])],
  ['is it you: a passkey', {}, () => isItYou(['passkey'])],
  [
    'is it you: a passkey, at the device',
    { [OPTIONS]: 'waits' },
    async () => {
      await isItYou(['passkey'])
      await press('reauth-passkey')
    },
  ],
  ...([['passkey', 'password'], ['passkey']] as const).map((methods): Scene => [
    `is it you: ${methods.join(' and ')}, no passkey used`,
    { [OPTIONS]: CHALLENGE },
    async () => {
      await isItYou([...methods])
      await press('reauth-passkey')
    },
  ]),
  [
    'is it you: a passkey that is not right',
    { [OPTIONS]: CHALLENGE, [PROOF]: 403 },
    async () => {
      prompt = passkeyUsed
      await isItYou(['passkey'])
      await press('reauth-passkey')
    },
  ],
  [
    'is it you: a passkey that cannot be asked for',
    { [OPTIONS]: 500 },
    async () => {
      await isItYou(['passkey'])
      await press('reauth-passkey')
    },
  ],
  [
    'is it you: the password instead of a passkey',
    {},
    async () => {
      await isItYou(['passkey', 'password'], true)
      await press('reauth-use-password')
    },
  ],
  ...[false, true].map((twoStep): Scene => [
    `is it you: the password${twoStep ? ' and a code' : ''}, left empty`,
    {},
    async () => {
      await isItYou(['password'], twoStep)
      await press('reauth-confirm')
    },
  ]),
  ...(['waits', ...TROUBLE] as const).map((answer): Scene => [
    `is it you: the password, sent: ${answer}`,
    { [PROOF]: answer },
    async () => {
      await isItYou(['password'])
      await type('[data-test-id="reauth-password"]', LONG_ENOUGH)
      await press('reauth-confirm')
    },
  ]),
  ['is it you: a code by email', {}, () => isItYou(['email'])],
  ...(['waits', ...TROUBLE] as const).map((answer): Scene => [
    `is it you: a code by email, asked for: ${answer}`,
    { [MAIL_CODE]: answer },
    async () => {
      await isItYou(['email'])
      await press('reauth-email-send')
    },
  ]),
  [
    'is it you: a code by email, sent, and the form left empty',
    {},
    async () => {
      await isItYou(['email'], true)
      await press('reauth-email-send')
      await press('reauth-confirm')
    },
  ],
  [
    'is it you: a code by email, and a new one',
    {},
    async () => {
      await isItYou(['email'])
      await press('reauth-email-send')
      await press('reauth-email-again')
    },
  ],
  [
    'is it you: a code by email, typed: breaks',
    { [PROOF]: 'breaks' },
    async () => {
      await isItYou(['email'])
      await press('reauth-email-send')
      await type('[data-test-id="reauth-email-code"]', '123456')
      await press('reauth-confirm')
    },
  ],
  [
    'is it you: a code by email, and a new one on its way, with the first being checked',
    { [PROOF]: 'waits' },
    async () => {
      await isItYou(['email'])
      await press('reauth-email-send')
      await type('[data-test-id="reauth-email-code"]', '123456')
      await press('reauth-confirm')
      serverNowSays({ [MAIL_CODE]: 'waits' })
      await press('reauth-email-again')
    },
  ],
]

// ── An address to confirm, and what a link did ───────────────────────

const AGAIN = 'POST /api/auth/resend-verification'
const PORTAL = 'POST /api/billing/portal'
const FINISH = 'POST /api/auth/email-link/finish'
const confirmEmail = () =>
  draw(() => <ConfirmEmailScreen email={EMAIL} billingAccount onSignOut={nothing} />)
const banner = () => draw(() => <VerifyEmailBanner />)
const signedIn = setIsAuthenticated

const CLEARED: readonly (readonly [ClearedBy, ClearedKind[]])[] = (
  ['google', 'email-code', 'reset'] as const
).flatMap((by) =>
  (
    [
      ['password'],
      ['two-factor'],
      ['passkeys'],
      ['password', 'two-factor'],
      ['password', 'passkeys', 'api-tokens'],
      ['passkeys', 'two-factor'],
    ] satisfies ClearedKind[][]
  )
    // A reset has just set the password, so nothing is said of it alone.
    .filter((kinds) => by !== 'reset' || kinds.join() !== 'password')
    .map((kinds) => [by, kinds] as const)
)

const OUTCOMES = [
  ['everified=1', 'Email confirmed. Your account is all set.'],
  ['everified_error=expired', 'That link has expired.'],
  ['everified_error=used', "That link doesn't work anymore."],
  ['everified=1&change=1', 'Email changed. Your account uses the new address from now on.'],
  [
    'everified_error=expired&change=1',
    'That email change link has expired. Save the new address in Settings to get a fresh one.',
  ],
  [
    'everified_error=email_taken&change=1',
    'Another account uses that address now, so your email stays as it was.',
  ],
  ['everified_error=used&change=1', "That link doesn't work anymore."],
] as const

const CONFIRM_SCENES: readonly Scene[] = [
  ['an address to confirm', {}, confirmEmail],
  ...([{}, 'waits', ...TROUBLE] as const).map((answer): Scene => [
    `an address to confirm, the link sent again: ${JSON.stringify(answer)}`,
    { [AGAIN]: answer },
    async () => {
      await confirmEmail()
      await press('confirm-email-resend')
    },
  ]),
  ...(['waits', 500, 'lost'] as const).map((answer): Scene => [
    `an address to confirm, the billing page: ${answer}`,
    { [PORTAL]: answer },
    async () => {
      await confirmEmail()
      await press('confirm-email-billing')
    },
  ]),
  ...(['expired', 'used'] as const).map((why): Scene => [
    `an address to confirm, after a link that is ${why}`,
    {},
    async () => {
      opened(`everified_error=${why}`)
      await confirmEmail()
    },
  ]),
  ...['', '&change=1'].flatMap((change): Scene[] => {
    const answers = { [FINISH]: { outcome: 'other_account', change: change !== '' } }
    const link = change === '' ? 'a confirm link' : 'a change of address'
    return [
      [
        `an address to confirm, with ${link} of another account`,
        answers,
        async () => {
          opened(`everified_error=signin_required${change}`)
          await confirmEmail()
        },
      ],
      [
        `the app, with ${link} of another account`,
        answers,
        async () => {
          opened(`everified_error=signin_required${change}`)
          signedIn(true)
          await banner()
        },
      ],
    ]
  }),
  ...OUTCOMES.map(([fragment]): Scene => [
    `the app, after ${fragment}`,
    {},
    async () => {
      opened(fragment)
      await banner()
    },
  ]),
  ...CLEARED.map(([by, kinds]): Scene => [
    `after ${by} removed ${kinds.join(' and ')}`,
    {},
    async () => {
      markAccessCleared(by, kinds)
      await (by === 'reset' ? openSignIn() : banner())
    },
  ]),
]

// ── A new password ───────────────────────────────────────────────────

const LINK = 'GET /api/auth/reset-password?token=abc'
const RESET = 'POST /api/auth/reset-password'
const WORKS = { [LINK]: { valid: true } }

async function resetPassword(first?: string, second = first) {
  // It leaves for the sign-in screen a moment after it is done.
  holdTime()
  history.replaceState(null, '', '/#reset-password?token=abc')
  await draw(() => <ResetPassword />)
  if (first === undefined || second === undefined) return
  await type('form input[autocomplete="new-password"]', first)
  const repeat = stage().querySelectorAll<HTMLInputElement>('form input')[1]
  repeat.id = 'repeat'
  await type('#repeat', second)
  await send()
}

const RESET_SCENES: readonly Scene[] = [
  ...(['waits', { valid: false }, 500, 'lost', {}] as const).map((answer): Scene => [
    `a reset link, checked: ${JSON.stringify(answer)}`,
    { [LINK]: answer },
    () => resetPassword(),
  ]),
  ['a new password', WORKS, () => resetPassword()],
  ['a new password, left empty', WORKS, () => resetPassword('')],
  [
    'a new password, too short and not the same twice',
    WORKS,
    () => resetPassword('short', 'other'),
  ],
  ...([{}, 'waits', 400, ...TROUBLE] as const).map((answer): Scene => [
    `a new password, sent: ${JSON.stringify(answer)}`,
    { ...WORKS, [RESET]: answer },
    () => resetPassword(LONG_ENOUGH),
  ]),
]

const SCENES = [
  ...SIGN_IN_SCENES,
  ...STEP_SCENES,
  ...REAUTH_SCENES,
  ...CONFIRM_SCENES,
  ...RESET_SCENES,
]
const play = (name: string) => playOf(SCENES, name)
const messages = () => toasts().map((toast) => toast.message)

/** What is the same in every language. */
const THEIRS = [
  ...['Token Circles', 'Google', `v${displayVersion()}`],
  ...[EMAIL, 'k•••@example.com', 'r•••@example.com', '@example.com', 'XXXXX-XXXXX'],
]

setTheStage({ now: NOW })
beforeEach(() => {
  for (const say of ['info', 'error'] as const) vi.spyOn(console, say).mockImplementation(nothing)
  sessionStorage.clear()
  history.replaceState(null, '', '/')
  localStorage.setItem('finance_storage_mode', 'self-hosted')
  prompt = () => Promise.reject(new DOMException('', 'NotAllowedError'))
  vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
  Object.defineProperty(window.navigator, 'credentials', {
    configurable: true,
    value: { get: () => prompt() },
  })
  __resetConnectivityForTest()
  __setConnectivityForTest({ online: () => true, probe: async () => true })
  installConnectivity()
})
afterEach(async () => {
  takeEmailVerifyResult()
  asked.question = null
  signedIn(false)
  __resetConnectivityForTest()
})

describe('a sentence that was put together from pieces reads as it did', () => {
  const WHERE =
    "within an hour in the browser you signed up in and you're signed in. Later, or anywhere else, it asks you to sign in first."

  it.each([
    [
      'the sign-in form, sent: 401',
      '[data-test-id="login-error"]',
      `That email and password don't match, or the email isn't confirmed yet. Just signed up? Open the link we emailed you ${WHERE}`,
    ],
    ['the sign-in form', '[class*="accountGroup"]', "Don't have an account? Create one"],
    ['the form for a new account', '[class*="accountGroup"]', 'Already have an account? Sign in'],
    [
      'check your inbox',
      '[data-test-id="check-inbox-lead"]',
      `We sent a link to robin@example.com. Open it ${WHERE}`,
    ],
    [
      'check your inbox, the link sent again: {}',
      '[data-test-id="check-inbox-sent"]',
      'If robin@example.com still needs confirming, a fresh link is on its way. Only the newest link works.',
    ],
    [
      'a code by email, sent',
      '[class*="lead"]',
      'If robin@example.com has an account, a 6-digit code is on its way. Enter it below. It expires in 10 minutes.',
    ],
    [
      'a sign-up to finish',
      '[data-test-id="finish-signup-lead"]',
      'This link is for r•••@example.com. Enter that address and its password to confirm it and sign in.',
    ],
    [
      'an address to confirm',
      '[data-test-id="confirm-email-lead"]',
      "Open the link we sent to robin@example.com in this browser and you're in, or send it again. Opening it in another browser or on another device? Sign in there with your password, then come back to this tab.",
    ],
  ])('%s', async (scene, selector, words) => {
    await play(scene)
    expect(lines(selector)).toEqual([words])
  })

  it('a code by email that did not arrive', async () => {
    await play('a code by email, sent')
    expect(lines('[class*="links"]')).toEqual(['Nothing arrived? Send another', 'Back to sign in'])
  })

  it.each([
    ['is it you: a code by email', 'robin@example.com'],
    ['is it you: a code by email, asked for: breaks', 'robin@example.com'],
    [
      'is it you: a code by email, sent, and the form left empty',
      'We sent a code to robin@example.com.',
    ],
    ['is it you: a code by email, and a new one', 'We sent a new code to robin@example.com.'],
  ])('%s', async (scene, words) => {
    await play(scene)
    expect(lines('[role="status"]')).toEqual([words])
  })

  it.each([
    [
      'is it you: passkey and password, no passkey used',
      'No passkey was used. Try again, or use your password.',
    ],
    [
      'is it you: passkey, no passkey used',
      'No passkey was used. Try again, or sign out and in again.',
    ],
    ['is it you: a passkey that is not right', "That passkey didn't confirm it's you. Try again."],
    ['is it you: a code by email, asked for: breaks', "That didn't work. Try again."],
  ])('%s, and why', async (scene, words) => {
    await play(scene)
    expect(lines('[data-test-id="reauth-problem"]')).toEqual([words])
  })
})

describe('each outcome has the words that are its own', () => {
  it.each(OUTCOMES)('after %s', async (fragment, words) => {
    await play(`the app, after ${fragment}`)
    expect(messages()).toEqual([words])
  })

  it.each([
    [429, 'Too many requests. Try again a little later.'],
    [500, 'Could not resend the email (500)'],
    ['breaks', "Couldn't send the link. Try again in a moment."],
  ])('the link not sent again: %s', async (answer, words) => {
    await play(`an address to confirm, the link sent again: ${JSON.stringify(answer)}`)
    expect(messages()).toEqual([words])
  })

  it.each([
    [
      'an address to confirm, the link sent again: {}',
      'confirm-email-sent',
      'Sent. Open the newest email: the links before it no longer work.',
    ],
    [
      'an address to confirm, the billing page: 500',
      'confirm-email-billing-problem',
      "Couldn't open the billing page. Try again in a moment.",
    ],
    [
      'an address to confirm, the billing page: lost',
      'confirm-email-billing-problem',
      "Couldn't open the billing page. Try again in a moment.",
    ],
    [
      'an address to confirm, the billing page: waits',
      'confirm-email-billing',
      'Opening the billing page…',
    ],
    ['an address to confirm', 'confirm-email-billing', 'Manage or cancel your subscription'],
    [
      'an address to confirm, after a link that is expired',
      'confirm-email-said',
      'That link has expired. Send the link again for a fresh one.',
    ],
    [
      'an address to confirm, after a link that is used',
      'confirm-email-said',
      "That link doesn't work anymore. Send the link again for a fresh one.",
    ],
    [
      'an address to confirm, with a confirm link of another account',
      'confirm-email-said',
      'That link is for another account. Sign out, then sign in to that account, and its address is confirmed as soon as you do.',
    ],
    [
      'an address to confirm, with a change of address of another account',
      'confirm-email-said',
      'That link is for another account. Sign out, then sign in to that account, and the change is made as soon as you do.',
    ],
    [
      'the sign-in form, after a link that is expired',
      'link-problem',
      'That link has expired. Send the link again for a fresh one.Send the link again',
    ],
    [
      'the sign-in form, after a link that is used',
      'link-problem',
      "That link doesn't work anymore. Send the link again for a fresh one.Send the link again",
    ],
    [
      'the form for a reset link, sent: {}',
      'auth-notice',
      'If an account exists for that email, a reset link is on its way. Check your inbox.',
    ],
    [
      'the sign-in form, with a change of address waiting',
      'auth-notice',
      'Sign in to finish changing your address.',
    ],
    [
      'the sign-in form, with a confirm link waiting: 500',
      'auth-notice',
      'Sign in to confirm your address.',
    ],
    ['the sign-in form, sent: breaks', 'login-error', "That didn't work. Try again."],
    [
      'the sign-in form, with a passkey that does not work',
      'passkey-error',
      'Could not start passkey sign-in',
    ],
    [
      'the sign-in form, with a passkey, and no connection',
      'passkey-error',
      'Could not reach the server',
    ],
    [
      'a sign-up to finish, sent: 401',
      'finish-signup-error',
      "That email and password don't match. Try again, or reset your password.",
    ],
    [
      'a sign-up to finish, whose link is gone',
      'finish-signup-gone',
      "This link can't finish here anymore. Open the newest link in your email, or send a fresh one.",
    ],
    ['a sign-up to finish, being checked', 'finish-signup-checking', 'Checking the link…'],
    ['a reset link, checked: {}', 'reset-check-failed', "That didn't work. Try again."],
  ])('%s', async (scene, id, words) => {
    await play(scene)
    expect(lines(`[data-test-id="${id}"]`)).toEqual([words])
  })

  it.each([
    ['a reset link, checked: "waits"', ['Checking your reset link…']],
    [
      'a reset link, checked: {"valid":false}',
      ['This reset link is invalid or has expired. Request a new one from the sign-in screen.'],
    ],
    [
      'a reset link, checked: {}',
      ["Your reset link wasn't checked, so it may still work.", "That didn't work. Try again."],
    ],
    ['a new password', ['Choose a new password.']],
    ['a new password, sent: {}', ['Password updated. Redirecting to sign in…']],
    [
      'a new password, sent: 400',
      ['This reset link is invalid or has expired. Request a new one from the sign-in screen.'],
    ],
  ])('%s, on the page for it', async (scene, words) => {
    await play(scene)
    expect(lines('p')).toEqual(words)
  })

  // An error nobody foresaw: each form says so itself.
  it.each([
    ['check your inbox, the link sent again: "breaks"', 'check-inbox-error'],
    ['a code by email, asked for: breaks', 'emailcode-error'],
    ['a code by email, typed: breaks', 'emailcode-error'],
    ['a sign-up to finish, sent: breaks', 'finish-signup-error'],
    ['a second factor, sent: breaks', 'twofa-error'],
    ['is it you: the password, sent: breaks', 'reauth-error'],
    ['is it you: a code by email, typed: breaks', 'reauth-error'],
    ['a new password, sent: "breaks"', 'reset-error'],
  ])('%s', async (scene, id) => {
    await play(scene)
    expect(lines(`[data-test-id="${id}"]`)).toEqual(["That didn't work. Try again."])
  })

  it.each([
    ['confirm link', 'and its address is confirmed as soon as you do.'],
    ['change of address', 'and the change is made as soon as you do.'],
  ])('a %s of another account, in the app', async (link, words) => {
    await play(`the app, with a ${link} of another account`)
    expect(lines('[data-testid="email-link-other-account"]')).toEqual([
      `That link is for another account. Sign out, then sign in to that account, ${words}`,
    ])
  })
})

describe('each form and step has the names that are its own', () => {
  it.each([
    ['the sign-in form', 'Sign in to access your finances.'],
    ['the form for a new account', 'Create your account.'],
    ['the form for a reset link, sent: null', 'Reset your password.'],
    ['the form for the confirm link', 'Send the confirm link again.'],
    ['the form for a new account, sent: {}', 'Check your inbox.'],
    [
      'the sign-in form, with a confirm link waiting: {"waiting":"confirm","email":"k•••@example.com"}',
      'Finish signing up.',
    ],
    ['the sign-in form, and then the second factor', 'Two-factor authentication'],
    ['the sign-in form, and then a code by email', 'Sign in by email'],
  ])('%s, under the name', async (scene, words) => {
    await play(scene)
    expect(lines('[class*="subtitle"]')).toEqual([words])
  })

  it.each([
    ['the sign-in form', '[role="presentation"]', 'or use email'],
    [
      'check your inbox',
      '[data-test-id="check-inbox-no-mail"]',
      'No mail after a few minutes? Check spam, or send the link again.',
    ],
    [
      'a code by email',
      '[class*="lead"]',
      "No password needed. We'll email you a 6-digit code that signs you in.",
    ],
    [
      'a sign-up to finish',
      '[data-test-id="finish-signup-not-you"]',
      'Not your sign-up? Close this page and nothing changes.',
    ],
    [
      'a second factor from the app',
      '[class*="lead"]',
      'Enter the 6-digit code from your authenticator app.',
    ],
    [
      'a second factor from the recovery',
      '[class*="lead"]',
      'Enter one of the recovery codes you saved when enabling two-factor authentication. Each works once.',
    ],
    ['is it you: a passkey', 'h2', 'Is it you?'],
    ['an address to confirm', 'h1', 'Confirm your email'],
  ])('%s, and what it says of itself', async (scene, selector, words) => {
    await play(scene)
    expect(lines(selector)).toEqual([words])
  })

  it.each([
    [
      'the sign-in form',
      [
        ...['Continue with Google', 'Show password', 'Forgot password?', 'Sign in'],
        ...['Email me a code', 'Use a passkey', 'Create one', 'Continue with no account'],
      ],
    ],
    [
      'the form for a new account',
      ['Continue with Google', 'Show password', 'Create account', 'Sign in'],
    ],
    ['the form for a reset link, sent: null', ['Send reset link', 'Back to sign in']],
    ['the form for the confirm link', ['Send the link again', 'Back to sign in']],
    ['check your inbox', ['Send the link again', 'Back to sign in']],
    ['a code by email', ['Email me a code', 'Back to sign in']],
    ['a code by email, sent', ['Paste code', 'Sign in', 'Send another', 'Back to sign in']],
    ['a sign-up to finish', ['Show password', 'Confirm and sign in', 'Forgot your password?']],
    ['a sign-up to finish, whose link is gone', ['Send the link again', 'Back to sign in']],
    [
      'a second factor from the app',
      ['Paste code', 'Verify', 'Lost your device? Use a recovery code', 'Back to sign in'],
    ],
    [
      'a second factor from the recovery',
      ['Paste code', 'Verify', 'Use an authenticator code instead', 'Back to sign in'],
    ],
    [
      'is it you: a passkey, or the password',
      ['About Is it you?', 'Use your passkey', 'Use your password', 'Cancel'],
    ],
    [
      'is it you: a passkey, at the device',
      ['About Is it you?', 'Waiting for your device…', 'Cancel'],
    ],
    [
      'is it you: the password instead of a passkey',
      [
        ...['About Is it you?', 'Show password', 'Paste code', 'Use your passkey'],
        ...['Cancel', 'Confirm'],
      ],
    ],
    ['is it you: a code by email', ['About Is it you?', 'Email me a code', 'Cancel']],
    [
      'is it you: a code by email, and a new one',
      ['About Is it you?', 'Paste code', 'Send a new code', 'Cancel', 'Confirm'],
    ],
    ['an address to confirm', ['send it again', 'Manage or cancel your subscription', 'Sign out']],
    ['a reset link, checked: {}', ['Try again', 'Back to sign in']],
    ['a new password', ['Show password', 'Show password', 'Set new password', 'Back to sign in']],
  ])('the buttons of %s', async (scene, names) => {
    await play(scene)
    const shared = ['Contact support', "Didn't get the email? Contact support"]
    const legal = [...stage().querySelectorAll('a')].map((link) => link.textContent.trim())
    expect(controls().filter((name) => ![...shared, ...legal].includes(name))).toEqual(names)
  })

  it.each([
    ['the sign-in form', 'Contact support'],
    ['an address to confirm', 'Contact support'],
    ['a reset link, checked: {"valid":false}', "Didn't get the email? Contact support"],
    ['a new password', "Didn't get the email? Contact support"],
  ])('the way to a person from %s', async (scene, words) => {
    await play(scene)
    expect(controls().filter((name) => name.includes('support'))).toEqual([words])
  })

  it.each([
    'after google removed password',
    'the app, with a confirm link of another account',
    'the app, with a change of address of another account',
  ])('the way to put away the line %s', async (scene) => {
    await play(scene)
    expect(controls()).toEqual(['Dismiss'])
  })

  it('why it asks who it is, behind the info glyph', async () => {
    await play('is it you: a passkey')
    await press('reauth-info')
    expect(byId('reauth-info-panel').textContent).toBe(
      'Token Circles asks before your account changes. One answer lasts 10 minutes.'
    )
  })

  it.each([
    ['the sign-in form, on its way', 'Signing in…'],
    ['the form for a new account, sent: "waits"', 'Creating your account…'],
    ['the form for a reset link, sent: "waits"', 'Sending…'],
    ['check your inbox, the link sent again: "waits"', 'Sending…'],
    ['a code by email, asked for: waits', 'Sending…'],
    ['a code by email, typed: waits', 'Checking…'],
    ['a sign-up to finish, sent: waits', 'Signing in…'],
    ['a second factor from the app, on its way', 'Checking…'],
    ['is it you: the password, sent: waits', 'Checking…'],
    ['a new password, sent: "waits"', 'Setting your password…'],
  ])('the button of %s', async (scene, words) => {
    await play(scene)
    expect(lines('form button[type="submit"]')).toEqual([words])
  })

  it.each([
    ['the sign-in form', ['Email address', 'Password']],
    ['a code by email', ['Email address']],
    ['a code by email, sent', ['Code from the email']],
    ['a sign-up to finish', ['Email address', 'Password']],
    ['a second factor from the app', ['Authentication code']],
    ['a second factor from the recovery', ['Recovery code']],
    [
      'is it you: the password instead of a passkey',
      ['Password', 'Authenticator or recovery code'],
    ],
    ['is it you: a code by email, and a new one', ['Code from the email']],
    ['a new password', ['New password', 'Confirm new password']],
  ])('the fields of %s', async (scene, names) => {
    await play(scene)
    expect(lines('form label')).toEqual(names)
  })

  it.each([
    ['the sign-in form, sent empty', ['email', 'password']],
    ['the form for a new account, sent empty', ['email', 'newPassword']],
    [
      'the form for a new account, with an address and a password that will not do',
      ['emailFormat', 'newPassword'],
    ],
    ['a code by email, with no address', ['email']],
    ['a code by email, left empty', ['emailCode']],
    ['a sign-up to finish, left empty', ['password']],
    ['a second factor from the app, left empty', ['appCode']],
    ['a second factor from the recovery, left empty', ['recoveryCode']],
    ['is it you: the password and a code, left empty', ['password', 'secondFactor']],
    ['is it you: a code by email, sent, and the form left empty', ['emailCode', 'secondFactor']],
    ['a new password, too short and not the same twice', ['newPassword', 'confirmPassword']],
  ] as const)('what is wrong with the fields of %s', async (scene, names) => {
    await play(scene)
    expect(lines('form [class*="error"]')).toEqual(names.map((name) => SIGN_IN_MESSAGES[name]))
  })
})

it('keeps the focus on the way to the other form', async () => {
  await play('the sign-in form')
  one('[class*="accountGroup"] button').focus()
  await otherForm()
  expect(document.activeElement?.textContent).toBe('Sign in')
  await otherForm()
  expect(document.activeElement?.textContent).toBe('Create one')
})

it('offers the confirm link again only while it says that the sign-in was refused', async () => {
  await play('the sign-in form, sent: 401')
  expect(byId('send-confirm-link')).not.toBeNull()
  serverSays({ [LOGIN]: 429 })
  await send()
  expect(byId('login-error').textContent).not.toBe('')
  expect(byId('send-confirm-link')).toBeNull()
})

it('still offers the confirm link again once another language opens', async () => {
  await play('the sign-in form, sent: 401')
  await openLanguage('en-XA')
  await settle()
  expect(byId('send-confirm-link')).not.toBeNull()
})

it('names the numbers the code works with', async () => {
  expect(SIGN_IN_MESSAGES.newPassword).toContain(`at least ${PASSWORD_MIN_LENGTH} characters`)
  expect(SIGN_IN_MESSAGES.supportMessage).toContain(
    `at least ${SUPPORT_MESSAGE_MIN_LENGTH} characters`
  )
  expect(SIGN_IN_MESSAGES.supportMessageLength).toContain(
    `${SUPPORT_MESSAGE_MAX_LENGTH.toLocaleString('en-US')} characters`
  )
  const { REAUTH } = await import('../reauth.messages')
  expect(REAUTH.why).toContain(`lasts ${REAUTH_MINUTES} minutes`)
  expect(CONFIRM_LINK_SIGN_IN.seconds).toBe(3600)
  // Read, not imported: the app's type check knows none of the Worker's own types.
  const codes = readFileSync(
    join(import.meta.dirname, '../../../../worker/src/login-codes.ts'),
    'utf8'
  )
  const [, minutes] = /LOGIN_CODE_TTL_MINUTES = (\d+);/.exec(codes)!
  const { SIGN_IN } = await import('../signIn.messages')
  expect(SIGN_IN.emailCodeSent({ email: EMAIL })).toContain(`expires in ${minutes} minutes`)
})

it('never says which of two proofs was the wrong one', () => {
  expect(REAUTH_WORDS.passwordAndCode).toBe(
    "That password and code didn't match. Check both and try again."
  )
  expect(REAUTH_WORDS.bothCodes).toBe("Those two codes didn't match. Check both and try again.")
})

describe('nothing one state said stays for the next', () => {
  const OPTIONS_LOGIN = 'POST /api/auth/passkeys/login/options'
  const said = () => stage().textContent
  const field = (id: string) => byId(id) as HTMLInputElement

  it('a passkey that failed, on the other form', async () => {
    await play('the sign-in form, with a passkey that does not work')
    expect(lines('[data-test-id="passkey-error"]')).not.toEqual([''])
    await otherForm()
    await otherForm()
    expect(lines('[data-test-id="passkey-error"]')).toEqual([''])
  })

  it.each([
    ['the next passkey', () => press('passkey-signin')],
    ['a password sent', () => fillIn()],
  ])('a passkey that failed, with %s', async (_next, act) => {
    await play('the sign-in form, with a passkey that does not work')
    serverNowSays({ [OPTIONS_LOGIN]: 'waits', [LOGIN]: 'waits' })
    await act()
    expect(lines('[data-test-id="passkey-error"]')).toEqual([''])
  })

  it.each([
    ['on the other form', otherForm],
    ['once a password is sent', () => fillIn()],
  ])('what the sign-in screen said as it opened, %s', async (_where, act) => {
    await play('the sign-in form, after a reset that removed something')
    const words = 'Resetting your password'
    expect(said()).toContain(words)
    serverNowSays({ [LOGIN]: 'waits' })
    await act()
    expect(said()).not.toContain(words)
  })

  it('a link that was sent again, while the next one is', async () => {
    await checkInbox()
    await press('check-inbox-resend')
    expect(byId('check-inbox-sent')).not.toBeNull()
    serverNowSays({ [RESEND]: 'waits' })
    await press('check-inbox-resend')
    expect(byId('check-inbox-sent')).toBeNull()
  })

  it('a code by email, once another is asked for, and the address it names', async () => {
    serverNowSays({ [CODE]: 401 })
    await codeSent('123456')
    await press('emailcode-resend')
    await type('[data-test-id="emailcode-email"]', 'kim@example.com')
    await send()
    expect(field('emailcode-code').value).toBe('')
    expect(said()).toContain('If kim@example.com has an account')
  })

  it('a code from the app, on the way to a recovery code', async () => {
    serverSays({ [SECOND]: 401 })
    await secondFactor('app', '123456')
    await press('twofa-use-recovery')
    expect(field('twofa-code').value).toBe('')
    expect(byId('twofa-error')?.textContent ?? '').toBe('')
  })

  it.each([
    ['passkey', 'is it you: a passkey that cannot be asked for', OPTIONS, 'reauth-passkey'],
    ['email', 'is it you: a code by email, asked for: breaks', MAIL_CODE, 'reauth-email-send'],
  ])('why a proof by %s failed, while it is tried again', async (_way, scene, request, button) => {
    await play(scene)
    expect(lines('[data-test-id="reauth-problem"]')).not.toEqual([''])
    serverNowSays({ [request]: 'waits' })
    await press(button)
    expect(lines('[data-test-id="reauth-problem"]')).toEqual([''])
  })

  it('why the billing page did not open, while it is opened again', async () => {
    await play('an address to confirm, the billing page: 500')
    serverNowSays({ [PORTAL]: 'waits' })
    await press('confirm-email-billing')
    expect(byId('confirm-email-billing-problem')).toBeNull()
  })
})

it('says that the billing page did not open when the answer has no words for it', async () => {
  serverSays({ [PORTAL]: { error: '' } })
  await confirmEmail()
  await press('confirm-email-billing')
  expect(byId('confirm-email-billing-problem').textContent).toBe(
    "Couldn't open the billing page. Try again in a moment."
  )
})

noPlainWordIsLeft(SCENES, THEIRS)
