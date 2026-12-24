import { createEffect, createSignal, Show } from 'solid-js'
import { CAPTCHA_ACTIONS } from '../../../shared/captchaActions'
import { addressProblems, SIGN_IN_MESSAGES } from '../../../shared/signInSchema'
import { markAccessCleared } from '../core/accessCleared'
import { api } from '../core/api'
import { FAILURE } from '../core/failures.messages'
import { slots, withSlots } from '../core/richText'
import CaptchaCheck from './CaptchaCheck'
import { createCaptchaGate } from './captchaGate'
import { codeInputProps, PasteCodeButton } from './codeEntry'
import { createForm, Field, FormNotice, SubmitButton } from './form'
import layoutStyles from './Layout.module.css'
import { SIGN_IN } from './signIn.messages'
import { reloadIntoTheApp } from './signInForm'
import styles from './SignInSteps.module.css'
import type { FieldErrors } from '../../../shared/refusal'

/**
 * Passwordless sign-in: ask the worker to mail a 6-digit code, then trade it for a session.
 * The endpoint answers the same neutral ok whether or not the address has an account, so the
 * code step always follows a send — no branch here may reveal what the server refused to.
 * A 2FA account still gets the authenticator challenge after the code (via onTwofa).
 *
 * Both steps are kit forms. An address that is not one, or a code left empty, is said under its
 * field before anything is sent; a code the Worker does not take is said under the code field, in
 * one answer for a wrong, spent or expired code. A limit reached and a request the captcha stopped
 * are said in the form's notice (captchaGate.ts).
 */
export default function EmailCodeLogin(props: {
  email?: string
  onBack: () => void
  onTwofa: () => void
}) {
  const [step, setStep] = createSignal<'request' | 'verify'>('request')
  // The widget shows here only when Cloudflare wants a click; the send holds for its token rather
  // than the button waiting for it (captchaGate.ts).
  const captcha = createCaptchaGate()

  const request = createForm<{ email: string }>({
    // The address the screen had when this step opened.
    initial: { email: props.email ?? '' },
    check: (values) => addressProblems(values),
    blocked: captcha.asking,
    send: async (values) => {
      let token: string | undefined
      try {
        token = await captcha.next()
        await api.requestEmailCode(values.email.trim(), token)
      } catch (error) {
        throw captcha.explain(error, token)
      }
    },
    saved: () => {
      code.reset()
      setStep('verify')
    },
    failure: () => FAILURE.didNotWork,
  })

  const code = createForm<{ code: string }, 'second-factor'>({
    initial: { code: '' },
    check: (values): FieldErrors =>
      values.code.trim() === '' ? { code: SIGN_IN_MESSAGES.emailCode } : {},
    send: async (values): Promise<'second-factor'> => {
      const answer = await api.verifyEmailCode(request.values.email.trim(), values.code.trim())
      // Inbox proven, but the account wants the authenticator too: hand over.
      if (answer.twofaRequired) return 'second-factor'
      // What confirming the address removed, if anything: the app names it after the reload.
      markAccessCleared('email-code', answer.cleared)
      return reloadIntoTheApp()
    },
    saved: () => {
      props.onTwofa()
    },
    failure: () => FAILURE.didNotWork,
  })

  // The verify form replaces the request form wholesale, dropping focus on <body>; put it on
  // the code field the user is about to type into.
  let codeInput: HTMLInputElement | undefined
  const setCode = (value: string) => {
    code.set('code', value)
  }
  createEffect(() => {
    if (step() === 'verify') codeInput?.focus()
  })

  return (
    <Show
      when={step() === 'verify'}
      fallback={
        <>
          <p class={styles.lead}>{SIGN_IN.emailCodeLead}</p>
          <FormNotice form={request} testId="emailcode-error" />
          <form {...request.attrs}>
            <Field form={request} name="email" label={SIGN_IN.email} class={styles.field} floating>
              {(control) => (
                <input
                  {...control}
                  type="email"
                  data-test-id="emailcode-email"
                  value={request.values.email}
                  onInput={(e) => request.set('email', e.currentTarget.value)}
                  autocomplete="username"
                  class={styles.input}
                />
              )}
            </Field>
            <CaptchaCheck
              gate={captcha}
              action={CAPTCHA_ACTIONS.emailCode}
              hintClass={styles.hint}
            />
            <SubmitButton
              data-test-id="emailcode-send"
              busy={request.submitting()}
              blocked={captcha.asking()}
              aria-describedby={captcha.asking() ? captcha.hintId : undefined}
              busyLabel={captcha.busyLabel(SIGN_IN.sending)}
              class={`${layoutStyles.btn} ${layoutStyles.btnPrimary} ${styles.submit}`}
            >
              {SIGN_IN.emailMeACode}
            </SubmitButton>
            <p class={styles.links}>
              <button
                type="button"
                data-test-id="emailcode-back"
                class={`${styles.link} ${styles.linkQuiet}`}
                onClick={() => {
                  props.onBack()
                }}
              >
                {SIGN_IN.backToSignIn}
              </button>
            </p>
          </form>
        </>
      }
    >
      <p class={styles.lead}>
        {withSlots(SIGN_IN.emailCodeSent(slots('email')), {
          email: () => <strong>{request.values.email.trim()}</strong>,
        })}
      </p>
      <FormNotice form={code} testId="emailcode-error" />
      <form {...code.attrs}>
        <Field
          form={code}
          name="code"
          label={SIGN_IN.codeFromEmail}
          class={styles.field}
          labelClass={styles.label}
        >
          {(control) => (
            <input
              {...control}
              {...codeInputProps(() => 'digits', setCode)}
              ref={codeInput}
              data-test-id="emailcode-code"
              placeholder="123456"
              value={code.values.code}
              class={`${styles.input} ${styles.code}`}
            />
          )}
        </Field>
        <PasteCodeButton
          kind="digits"
          set={setCode}
          input={() => codeInput}
          testId="emailcode-paste"
        />
        <SubmitButton
          data-test-id="emailcode-verify"
          busy={code.submitting()}
          busyLabel={SIGN_IN.checking}
          class={`${layoutStyles.btn} ${layoutStyles.btnPrimary} ${styles.submit}`}
        >
          {SIGN_IN.signIn}
        </SubmitButton>
        <p class={styles.links}>
          {withSlots(SIGN_IN.nothingArrived(slots('again')), {
            again: () => (
              <button
                type="button"
                data-test-id="emailcode-resend"
                class={styles.link}
                onClick={() => {
                  request.reset({ ...request.values })
                  setStep('request')
                }}
              >
                {SIGN_IN.sendAnother}
              </button>
            ),
          })}
        </p>
        <p class={styles.links}>
          <button
            type="button"
            data-test-id="emailcode-verify-back"
            class={`${styles.link} ${styles.linkQuiet}`}
            onClick={() => {
              props.onBack()
            }}
          >
            {SIGN_IN.backToSignIn}
          </button>
        </p>
      </form>
    </Show>
  )
}
