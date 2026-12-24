import { createSignal, Match, onMount, Switch } from 'solid-js'
import { CAPTCHA_ACTIONS } from '../../../shared/captchaActions'
import { api } from '../core/api'
import { ApiError } from '../core/apiError'
import { clearLinkWaiting, linkWaiting, noteAddressConfirmed } from '../core/emailVerification'
import { FAILURE } from '../core/failures.messages'
import { slots, withSlots } from '../core/richText'
import CaptchaCheck from './CaptchaCheck'
import { createCaptchaGate } from './captchaGate'
import { createForm, Field, FormNotice, NOT_SENT, SubmitButton } from './form'
import layoutStyles from './Layout.module.css'
import { SIGN_IN } from './signIn.messages'
import { reloadIntoTheApp, signInChecks } from './signInForm'
import styles from './SignInSteps.module.css'
import type { FieldErrors } from '../../../shared/refusal'
import type { SignInMode } from './signInForm'

/**
 * Finish signing up: the sign-in screen's step for a confirm link opened signed out, in a browser
 * the link does not sign in by itself (another browser, another device, or later than the sign-up
 * marker lasts; shared/confirmLinkSignIn.ts).
 *
 * The Worker left the link unspent, with a marker in this browser that scripts cannot read
 * (worker/src/email-link.ts), and says which address it waits for (GET /api/auth/email-link) by
 * its first character and its domain, as in k•••@example.com. The page shows that and asks for
 * the address and its password, in fields a password manager fills. The sign-in it sends is the
 * ordinary one (POST /api/auth/login) with the address typed, which spends the link it finds in
 * the marker for that account: it confirms the address and signs in, or asks for the second
 * factor first (TwofaChallenge, through onTwofa). Another account's address and password sign in
 * to that account, and the app says the link is for another account, as after any sign-in.
 *
 * - An address and password the Worker does not take are said for the whole form, unless the link
 *   stopped waiting meanwhile (used in another browser, replaced by a newer one, run out): then
 *   the page says it can't finish here, with the way to a fresh link.
 * - A page left open longer than the marker lasts sends nothing, and says the same.
 * - With no answer about the link (offline, a limit reached), the screen goes back to its sign-in
 *   form, which finishes the link as well (onUnavailable).
 */
export default function FinishSignUp(props: {
  /** The address as typed here: the sign-in form keeps it for every way back. */
  onAddress: (email: string) => void
  /** Another way in, with the address kept: the sign-in, a reset link, or a fresh confirm link. */
  onLeave: (to: Extract<SignInMode, 'login' | 'forgot' | 'confirm'>) => void
  onTwofa: () => void
  onUnavailable: () => void
}) {
  const [state, setState] = createSignal<'checking' | 'ready' | 'gone'>('checking')
  /** The address the link waits for, as the Worker shows it: k•••@example.com. */
  const [masked, setMasked] = createSignal('')
  // The check solved for a wrong password covers the next tries, as on the sign-in form.
  const captcha = createCaptchaGate({ signingIn: () => true })

  const nothingWaits = () => {
    clearLinkWaiting()
    setState('gone')
  }

  /** Whether the link still waits; a check that fails to answer counts as yes. */
  const stillWaiting = async (): Promise<boolean> => {
    try {
      return (await api.confirmLinkWaiting()) !== null
    } catch {
      return true
    }
  }

  const form = createForm<{ email: string; password: string }, 'second-factor'>({
    initial: { email: '', password: '' },
    // The sign-in form's checks, as the sign-in this sends to: an address in the format.
    check: (values): FieldErrors => signInChecks('login', values),
    blocked: captcha.asking,
    send: async (values): Promise<'second-factor'> => {
      // The marker this page finishes the link with has run out: nothing it sends can finish it.
      if (linkWaiting() === null) {
        nothingWaits()
        throw NOT_SENT
      }
      const email = values.email.trim()
      let token: string | undefined
      try {
        token = await captcha.next()
        let login: Awaited<ReturnType<typeof api.loginWithPassword>>
        try {
          login = await api.loginWithPassword(email, values.password, token)
        } catch (error) {
          // As on the sign-in form (signInForm.ts): a try that went out on the cover alone goes
          // again with the next token when the Worker asks for the check.
          if (!captcha.checkAgain(error, token)) throw error
          token = await captcha.next()
          login = await api.loginWithPassword(email, values.password, token)
        }
        captcha.signedIn()
        if (login?.emailConfirmed) noteAddressConfirmed()
        if (login?.twofaRequired) return 'second-factor'
        return await reloadIntoTheApp()
      } catch (error) {
        const explained = captcha.explain(error, token)
        if (!(explained instanceof ApiError) || explained.status !== 401) throw explained
        if (!(await stillWaiting())) {
          nothingWaits()
          throw NOT_SENT
        }
        // The address and password typed sign in to no account, and the link still waits.
        throw new ApiError(401, () => SIGN_IN.finishRefused)
      }
    },
    saved: () => {
      props.onTwofa()
    },
    failure: () => FAILURE.didNotWork,
  })

  // Which address the link waits for, if it still waits.
  onMount(() => {
    void api
      .confirmLinkWaiting()
      .then((waiting) => {
        if (waiting === null) {
          nothingWaits()
          return
        }
        setMasked(waiting.masked)
        setState('ready')
      })
      .catch(() => {
        props.onUnavailable()
      })
  })

  return (
    <div data-test-id="finish-signup">
      <Switch>
        <Match when={state() === 'checking'}>
          <p class={styles.lead} role="status" data-test-id="finish-signup-checking">
            {SIGN_IN.checkingLink}
          </p>
        </Match>
        <Match when={state() === 'gone'}>
          <p class={styles.lead} role="status" data-test-id="finish-signup-gone">
            {SIGN_IN.finishGone}
          </p>
          <p class={styles.links}>
            <button
              type="button"
              data-test-id="finish-signup-send-again"
              class={styles.link}
              onClick={() => {
                props.onLeave('confirm')
              }}
            >
              {SIGN_IN.sendLinkAgain}
            </button>
          </p>
          <p class={styles.links}>
            <button
              type="button"
              data-test-id="finish-signup-back"
              class={`${styles.link} ${styles.linkQuiet}`}
              onClick={() => {
                props.onLeave('login')
              }}
            >
              {SIGN_IN.backToSignIn}
            </button>
          </p>
        </Match>
        <Match when={state() === 'ready'}>
          <p class={styles.lead} data-test-id="finish-signup-lead">
            {withSlots(SIGN_IN.finishLead(slots('email')), {
              email: () => <strong data-test-id="finish-signup-address">{masked()}</strong>,
            })}
          </p>
          <FormNotice form={form} testId="finish-signup-error" />
          <form
            {...form.attrs}
            onSubmit={(event) => {
              // While Cloudflare's box waits for a tick there is no submit.
              if (captcha.asking()) {
                event.preventDefault()
                return
              }
              void form.submit(event)
            }}
          >
            <Field
              form={form}
              name="email"
              id="finish-signup-email"
              label={SIGN_IN.email}
              class={styles.field}
              floating
            >
              {(control) => (
                <input
                  {...control}
                  type="email"
                  name="email"
                  value={form.values.email}
                  onInput={(e) => {
                    form.set('email', e.currentTarget.value)
                    props.onAddress(e.currentTarget.value)
                  }}
                  // A password manager fills the address and the password together.
                  autocomplete="username"
                  class={styles.input}
                />
              )}
            </Field>
            <Field
              form={form}
              name="password"
              id="finish-signup-password"
              label={SIGN_IN.password}
              class={styles.field}
              floating
              reveal
            >
              {(control) => (
                <input
                  {...control}
                  name="password"
                  value={form.values.password}
                  onInput={(e) => form.set('password', e.currentTarget.value)}
                  autocomplete="current-password"
                  class={styles.input}
                />
              )}
            </Field>
            <CaptchaCheck gate={captcha} action={CAPTCHA_ACTIONS.signIn} hintClass={styles.hint} />
            <SubmitButton
              data-test-id="finish-signup-submit"
              busy={form.submitting()}
              blocked={captcha.asking()}
              aria-describedby={captcha.asking() ? captcha.hintId : undefined}
              busyLabel={captcha.busyLabel(SIGN_IN.signingIn)}
              class={`${layoutStyles.btn} ${layoutStyles.btnPrimary} ${styles.submit}`}
            >
              {SIGN_IN.confirmAndSignIn}
            </SubmitButton>
          </form>
          <p class={styles.links}>
            <button
              type="button"
              data-test-id="finish-signup-forgot"
              class={styles.link}
              onClick={() => {
                props.onLeave('forgot')
              }}
            >
              {SIGN_IN.forgotYourPassword}
            </button>
          </p>
          <p class={styles.hint} data-test-id="finish-signup-not-you">
            {SIGN_IN.notYourSignUp}
          </p>
        </Match>
      </Switch>
    </div>
  )
}
