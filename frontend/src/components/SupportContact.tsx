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
import CaptchaCheck from './CaptchaCheck'
import { createCaptchaGate } from './captchaGate'
import { createForm, Field, FormNotice, SubmitButton } from './form'
import styles from './SignInSteps.module.css'
import { SUPPORT } from './support.messages'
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
  useSheetViewport(open)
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
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false)
            }}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(0,0,0,0.5)',
              display: 'flex',
              'align-items': 'center',
              'justify-content': 'center',
              padding: '16px',
              'box-sizing': 'border-box',
              'overflow-x': 'hidden',
              'overscroll-behavior': 'contain',
              'z-index': 2000,
            }}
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
              style={{
                'box-sizing': 'border-box',
                width: '100%',
                'max-width': 'min(420px, 100%)',
                'max-height': 'calc(var(--vvh, 100dvh) - 32px)',
                'overflow-x': 'hidden',
                'overflow-y': 'auto',
                'overscroll-behavior': 'contain',
                padding: '24px',
                'border-radius': '16px',
                background: 'var(--surface, #151a23)',
                border: '1px solid var(--border-dialog)',
                'text-align': 'left',
              }}
            >
              <h3
                id="support-contact-heading"
                style={{ margin: '0 0 4px', 'font-size': '18px', color: 'var(--text)' }}
              >
                {SUPPORT.title}
              </h3>
              <Show
                when={status() !== 'sent'}
                fallback={
                  <>
                    <p
                      style={{
                        color: 'var(--text-secondary)',
                        'font-size': '14px',
                        margin: '8px 0 16px',
                      }}
                    >
                      {SUPPORT.thanks}
                    </p>
                    <Show when={ticketId()}>
                      <p style={{ 'font-size': '13px', margin: '0 0 16px', color: 'var(--text)' }}>
                        {withSlots(SUPPORT.reference(slots('ticket')), {
                          ticket: () => <strong>{ticketId()}</strong>,
                        })}
                      </p>
                    </Show>
                    <div style={{ display: 'flex', 'justify-content': 'flex-end' }}>
                      <button
                        type="button"
                        onClick={() => setOpen(false)}
                        style={{
                          padding: '9px 16px',
                          'border-radius': '8px',
                          border: 'none',
                          background: 'var(--primary)',
                          color: 'var(--on-primary)',
                          cursor: 'pointer',
                          'font-size': '14px',
                        }}
                      >
                        {SUPPORT.done}
                      </button>
                    </div>
                  </>
                }
              >
                <p
                  style={{
                    color: 'var(--text-secondary)',
                    'font-size': '13px',
                    margin: '0 0 14px',
                  }}
                >
                  {props.intro ?? SUPPORT.intro}
                </p>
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
                  <div style={{ display: 'flex', gap: '8px', 'justify-content': 'flex-end' }}>
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      style={{
                        padding: '9px 16px',
                        'border-radius': '8px',
                        border: '1px solid var(--border, rgba(255,255,255,0.12))',
                        background: 'transparent',
                        color: 'var(--text)',
                        cursor: 'pointer',
                        'font-size': '14px',
                      }}
                    >
                      {WORDS.cancel}
                    </button>
                    <SubmitButton
                      busy={form.submitting()}
                      blocked={captcha.asking()}
                      aria-describedby={captcha.asking() ? captcha.hintId : undefined}
                      busyLabel={captcha.busyLabel(SUPPORT.sending)}
                      style={{
                        padding: '9px 16px',
                        'border-radius': '8px',
                        border: 'none',
                        background: 'var(--primary)',
                        color: 'var(--on-primary)',
                        cursor: 'pointer',
                        'font-size': '14px',
                      }}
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
