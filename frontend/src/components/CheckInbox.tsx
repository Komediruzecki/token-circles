import { createSignal, Show } from 'solid-js'
import { CAPTCHA_ACTIONS } from '../../../shared/captchaActions'
import { whereTheLinkSignsIn } from '../../../shared/confirmLinkSignIn'
import { api } from '../core/api'
import { FAILURE } from '../core/failures.messages'
import { slots, withSlots } from '../core/richText'
import CaptchaCheck from './CaptchaCheck'
import { createCaptchaGate } from './captchaGate'
import { createForm, FormNotice, SubmitButton } from './form'
import layoutStyles from './Layout.module.css'
import { SIGN_IN } from './signIn.messages'
import styles from './SignInSteps.module.css'

/**
 * Check your inbox: what the sign-in screen shows once an account is created, and once the
 * confirm link is asked for again. A password account signs in after its address is confirmed,
 * so nothing here signs in. It reads the same whether or not the address
 * already had an account: the Worker answered both the same, and an address with an account gets
 * a notice instead of a link.
 *
 * It says where the link signs in (shared/confirmLinkSignIn.ts): opened soon enough in the browser
 * that signed up, it confirms the address and signs in by itself. Anywhere else, or later, it asks
 * for the password where it was opened (FinishSignUp), and a sign-in anywhere else is refused until
 * the address is confirmed.
 *
 * "Send the link again" asks for a fresh confirm link, signed out (POST
 * /api/auth/verify-email/resend), behind the captcha. A limit reached and a request the captcha
 * stopped are said in the notice (captchaGate.ts).
 *
 * With no mail after a few minutes, it says to look in spam or to send the link again: the button
 * above. It said to create the account again with the same password, which a few tries took into
 * the sign-up limit (review M18). On a phone its button and its link are 44px tall, as every sign-in
 * step's are (review D6).
 */
export default function CheckInbox(props: { email: string; onBack: () => void }) {
  // Its own widget: the form that sent the address is gone, and its token with it.
  const captcha = createCaptchaGate()
  const [sentAgain, setSentAgain] = createSignal(false)

  const resend = createForm<{ email: string }>({
    initial: { email: props.email },
    check: () => ({}),
    blocked: captcha.asking,
    send: async (values) => {
      setSentAgain(false)
      let token: string | undefined
      try {
        token = await captcha.next()
        await api.resendConfirmLink(values.email, token)
      } catch (error) {
        throw captcha.explain(error, token)
      }
    },
    saved: () => setSentAgain(true),
    failure: () => FAILURE.didNotWork,
  })

  return (
    <div data-test-id="check-inbox">
      <p class={styles.lead} data-test-id="check-inbox-lead">
        {withSlots(SIGN_IN.linkSent({ ...slots('email'), where: whereTheLinkSignsIn() }), {
          email: () => (
            <span class={styles.address}>
              <strong data-test-id="check-inbox-address">{props.email}</strong>.
            </span>
          ),
        })}
      </p>
      <FormNotice form={resend} testId="check-inbox-error" />
      <Show when={sentAgain()}>
        <p class={styles.lead} role="status" data-test-id="check-inbox-sent">
          {withSlots(SIGN_IN.linkSentAgain(slots('email')), {
            email: () => <span class={styles.address}>{props.email}</span>,
          })}
        </p>
      </Show>
      <form {...resend.attrs}>
        <CaptchaCheck gate={captcha} action={CAPTCHA_ACTIONS.confirmLink} hintClass={styles.hint} />
        <SubmitButton
          data-test-id="check-inbox-resend"
          busy={resend.submitting()}
          blocked={captcha.asking()}
          aria-describedby={captcha.asking() ? captcha.hintId : undefined}
          busyLabel={captcha.busyLabel(SIGN_IN.sending)}
          class={`${layoutStyles.btn} ${layoutStyles.btnSecondary} ${styles.submit}`}
        >
          {SIGN_IN.sendLinkAgain}
        </SubmitButton>
        <p class={styles.hint} data-test-id="check-inbox-no-mail">
          {SIGN_IN.noMail}
        </p>
        <p class={styles.links}>
          <button
            type="button"
            data-test-id="check-inbox-back"
            class={`${styles.link} ${styles.linkQuiet}`}
            onClick={() => {
              props.onBack()
            }}
          >
            {SIGN_IN.backToSignIn}
          </button>
        </p>
      </form>
    </div>
  )
}
