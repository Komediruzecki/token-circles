import { onCleanup, onMount, Show } from 'solid-js'
import { CAPTCHA } from './captcha.messages'
import styles from './CaptchaCheck.module.css'
import Turnstile, { captchaStatusMessage, turnstileEnabled } from './Turnstile'
import type { JSX } from 'solid-js'
import type { CaptchaAction } from '../../../shared/captchaActions'
import type { CaptchaGate } from './captchaGate'

/** Out of sight and out of the layout, but still in the accessibility tree. */
const VISUALLY_HIDDEN: JSX.CSSProperties = {
  position: 'absolute',
  top: '0',
  left: '0',
  width: '1px',
  height: '1px',
  padding: '0',
  margin: '-1px',
  overflow: 'hidden',
  'clip-path': 'inset(50%)',
  'white-space': 'nowrap',
  border: '0',
}

/**
 * The captcha in a kit form: Cloudflare's widget, drawn only when it wants a click, and while it
 * waits for that click, a fixed bottom sheet holding the widget and the line that says to tick it.
 * Every form behind the captcha uses it the same way, with its submit button, and gives its form
 * `blocked: captcha.asking`:
 *
 *   <CaptchaCheck gate={captcha} action={CAPTCHA_ACTIONS.signIn} hintClass={...} />
 *   <SubmitButton
 *     busy={form.submitting()}
 *     busyLabel={captcha.busyLabel('Signing in…')}
 *     blocked={captcha.asking()}
 *     aria-describedby={captcha.describedBy()}
 *   >
 *
 * The sheet toggles CSS classes on the same persistent wrapper so Turnstile's container never
 * unmounts or moves in the DOM when `asking()` flips on or off.
 *
 * The line is a live region that is always on the page, out of sight while it says nothing, and
 * only its words come and go: a live region that appears together with its text is not reliably
 * announced (FormNotice.tsx).
 *
 * Focus coming back into the form starts the next check when the last token has gone out with a
 * send that worked (captchaGate.ts), once that send is over.
 */
export default function CaptchaCheck(props: {
  gate: CaptchaGate
  /**
   * The form the widget is for, by the name the Worker routes it posts to take
   * (shared/captchaActions.ts). One per widget: a form with modes passes the same one in every mode,
   * so its widget is drawn once and a solved check is not asked for again on a mode switch.
   */
  action: CaptchaAction
  hintClass?: string
}) {
  let slot: HTMLDivElement | undefined
  onMount(() => {
    const form = slot?.closest('form')
    if (!form) return
    const wake = () => {
      // Not while the form sends: a box Cloudflare drew now would sit beside "Signing in…".
      if (form.getAttribute('aria-busy') === 'true') return
      props.gate.wake()
    }
    form.addEventListener('focusin', wake)
    onCleanup(() => {
      form.removeEventListener('focusin', wake)
    })
  })

  const hintClassName = () =>
    props.gate.asking()
      ? props.hintClass
        ? `${styles.sheetHint} ${props.hintClass}`
        : styles.sheetHint
      : undefined

  return (
    <div
      ref={slot}
      data-test-id="captcha-slot"
      data-asking={props.gate.asking() ? 'true' : undefined}
      role={props.gate.asking() ? 'region' : undefined}
      aria-label={props.gate.asking() ? CAPTCHA.region : undefined}
      class={props.gate.asking() ? styles.bottomSheet : styles.slot}
    >
      <div class={props.gate.asking() ? styles.sheetInner : styles.slotInner}>
        <Show when={props.gate.asking()}>
          <p class={styles.sheetHeading} data-test-id="captcha-sheet-heading">
            {CAPTCHA.title}
          </p>
        </Show>
        <Turnstile
          action={props.action}
          appearance="interaction-only"
          size="flexible"
          panelId={props.gate.panelId}
          onToken={props.gate.onToken}
          onStatus={props.gate.onStatus}
          onWidget={props.gate.onWidget}
          onLoader={props.gate.onLoader}
        />
        <Show when={turnstileEnabled}>
          <div
            id={props.gate.hintId}
            data-test-id="captcha-hint"
            role="status"
            class={hintClassName()}
            style={props.gate.asking() ? {} : VISUALLY_HIDDEN}
          >
            {props.gate.asking() ? captchaStatusMessage('interactive') : ''}
          </div>
        </Show>
      </div>
    </div>
  )
}
