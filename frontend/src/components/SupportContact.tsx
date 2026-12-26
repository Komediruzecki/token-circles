import { createSignal, Show } from 'solid-js'
import { Portal } from 'solid-js/web'
import { CAPTCHA_ACTIONS } from '../../../shared/captchaActions'
import { language } from '../../../shared/i18n/languages'
import { supportProblems } from '../../../shared/signInSchema'
import { apiErrorFrom, networkError } from '../core/apiError'
import { withinTime } from '../core/loadFailure'
import { slots, withSlots } from '../core/richText'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { pressBeside } from '../utils/pressBeside'
import CaptchaCheck from './CaptchaCheck'
import { createCaptchaGate } from './captchaGate'
import { createForm, Field, FormNotice, SubmitButton } from './form'
import styles from './SignInSteps.module.css'
import { SUPPORT } from './support.messages'
import dialogStyles from './SupportContact.module.css'
import type { JSX } from 'solid-js'

// Hits the worker directly (not apiFetch) so it works in any storage mode and while signed out.
const API = (import.meta.env.VITE_API_URL ?? '') as string

function LifebuoyIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      style={{ 'vertical-align': '-2px' }}
    >
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="4" />
      <line x1="4.93" y1="4.93" x2="9.17" y2="9.17" />
      <line x1="14.83" y1="14.83" x2="19.07" y2="19.07" />
      <line x1="14.83" y1="9.17" x2="19.07" y2="4.93" />
      <line x1="4.93" y1="19.07" x2="9.17" y2="14.83" />
    </svg>
  )
}

/**
 * "Contact support" button + modal. Posts to the worker's /api/support/contact, which relays the
 * message to the private support inbox (the address is never exposed to the client). Drop it
 * anywhere — the sign-in screen, the reset screen, Settings.
 *
 * A kit form: an address that is missing or not an address, and a message shorter than 5
 * characters or longer than 5,000, are marked under their fields before anything is sent; a field
 * the Worker names is marked the same way. A limit reached and a request the captcha stopped are
 * said in the form's notice, and mark no field.
 */
export default function SupportContact(props: {
  label?: string
  prefillEmail?: string
  /** What the dialog says above its fields: help with signing in, unless a page says otherwise. */
  intro?: string
  /**
   * Opened from inside another form (the Loans dialog's "Match my bank to the cent"): the dialog
   * goes at the end of the page, so its form is not inside the other one, whose submit it would
   * otherwise also set off.
   */
  inForm?: boolean
  /** A class for the trigger in place of its quiet-link look. */
  class?: string
}) {
  const [open, setOpen] = createSignal(false)
  useSheetViewport(open, { overPages: props.inForm })
  const [status, setStatus] = createSignal<'idle' | 'sent'>('idle')
  const [ticketId, setTicketId] = createSignal('')
  // The widget is invisible unless Cloudflare wants a click, so the send button is never gated on
  // a token: the send waits for one instead. Normally it is there before the message is typed.
  const captcha = createCaptchaGate()

  const form = createForm<{ email: string; message: string }, string>({
    initial: { email: props.prefillEmail ?? '', message: '' },
    check: (values) => supportProblems(values),
    blocked: captcha.asking,
    send: async (values) => {
      let turnstileToken: string | undefined
      try {
        turnstileToken = await captcha.next()
        let response: Response
        try {
          // Outside apiFetch, whose deadlines it has no part in: on a line that never answers, Send
          // stayed busy for good.
          response = await withinTime(
            fetch(`${API}/api/support/contact`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Language': language() },
              body: JSON.stringify({
                email: values.email.trim(),
                message: values.message.trim(),
                turnstileToken,
              }),
            })
          )
        } catch (cause) {
          throw networkError(cause)
        }
        if (!response.ok) throw await apiErrorFrom(response)
        const data = (await response.json().catch(() => ({}))) as { ticketId?: unknown }
        return typeof data.ticketId === 'string' ? data.ticketId : ''
      } catch (error) {
        throw captcha.explain(error, turnstileToken)
      }
    },
    saved: (ticket) => {
      setTicketId(ticket)
      setStatus('sent')
    },
    failure: () => SUPPORT.notSent,
  })

  const start = () => {
    setOpen(true)
    setStatus('idle')
    form.reset({ ...form.values })
  }
  const dialog = (body: () => JSX.Element) => (props.inForm ? <Portal>{body()}</Portal> : body())

  return (
    <>
      {/* A button: it opens a dialog, and a keyboard reaches it. It was an <a> with no href, which
          Tab skips. A page's own class replaces the look of a quiet link. */}
      <button
        type="button"
        class={props.class}
        style={
          props.class
            ? undefined
            : {
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                'font-family': 'inherit',
                'font-size': '13px',
                display: 'inline-flex',
                'align-items': 'center',
                gap: '6px',
                padding: '0',
                border: '0',
                background: 'none',
              }
        }
        onClick={start}
      >
        <LifebuoyIcon />
        {props.label ?? SUPPORT.title}
      </button>

      <Show when={open()}>
        {dialog(() => (
          <div
            {...pressBeside(() => {
              setOpen(false)
            })}
            class={dialogStyles.overlay}
          >
            <div
              ref={(el) => {
                dialogFocus(el, {
                  onEscape: () => {
                    setOpen(false)
                  },
                })
              }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="support-contact-heading"
              class={dialogStyles.dialog}
            >
              <div class={dialogStyles.head}>
                <h3 id="support-contact-heading" class={dialogStyles.title}>
                  {SUPPORT.title}
                </h3>
                <button
                  type="button"
                  class="tc-close"
                  aria-label={WORDS.close}
                  onClick={() => setOpen(false)}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
              <Show
                when={status() !== 'sent'}
                fallback={
                  <>
                    <p class={dialogStyles.intro}>{SUPPORT.thanks}</p>
                    <Show when={ticketId()}>
                      <p class={dialogStyles.reference}>
                        {withSlots(SUPPORT.reference(slots('ticket')), {
                          ticket: () => <strong>{ticketId()}</strong>,
                        })}
                      </p>
                    </Show>
                    <div class={dialogStyles.actions}>
                      <button type="button" class="tc-primary" onClick={() => setOpen(false)}>
                        {SUPPORT.done}
                      </button>
                    </div>
                  </>
                }
              >
                <p class={dialogStyles.intro}>{props.intro ?? SUPPORT.intro}</p>
                <FormNotice form={form} testId="support-error" />
                <form {...form.attrs}>
                  <Field
                    form={form}
                    name="email"
                    label={SUPPORT.yourEmail}
                    class={styles.field}
                    labelClass={styles.label}
                  >
                    {(control) => (
                      <input
                        {...control}
                        type="email"
                        value={form.values.email}
                        onInput={(e) => form.set('email', e.currentTarget.value)}
                        autocomplete="email"
                        class={styles.input}
                      />
                    )}
                  </Field>
                  <Field
                    form={form}
                    name="message"
                    label={SUPPORT.message}
                    class={styles.field}
                    labelClass={styles.label}
                  >
                    {(control) => (
                      <textarea
                        {...control}
                        placeholder={SUPPORT.howCanWeHelp}
                        value={form.values.message}
                        onInput={(e) => form.set('message', e.currentTarget.value)}
                        rows={5}
                        class={styles.input}
                        style={{ resize: 'vertical' }}
                      />
                    )}
                  </Field>
                  {/* Invisible unless Cloudflare wants a click. It has to be rendered for a token to
                    exist at all — the send holds for one rather than the button being disabled by
                    it, and only a box waiting for a tick holds the button. */}
                  <CaptchaCheck
                    gate={captcha}
                    action={CAPTCHA_ACTIONS.support}
                    hintClass={styles.hint}
                  />
                  <div class={dialogStyles.actions}>
                    <button
                      type="button"
                      class={dialogStyles.cancel}
                      onClick={() => setOpen(false)}
                    >
                      {WORDS.cancel}
                    </button>
                    <SubmitButton
                      busy={form.submitting()}
                      blocked={captcha.asking()}
                      aria-describedby={captcha.asking() ? captcha.hintId : undefined}
                      busyLabel={captcha.busyLabel(SUPPORT.sending)}
                      class="tc-primary"
                    >
                      {SUPPORT.send}
                    </SubmitButton>
                  </div>
                </form>
              </Show>
            </div>
          </div>
        ))}
      </Show>
    </>
  )
}
