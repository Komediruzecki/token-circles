import { createSignal, createUniqueId, onCleanup, Show } from 'solid-js'
import { SIGN_IN_MESSAGES } from '../../../shared/signInSchema'
import { apiPost } from '../core/api'
import { ApiError, isCancelled, plainMessage } from '../core/apiError'
import { FAILURE } from '../core/failures.messages'
import { reauthQuestion } from '../core/reauth'
import { useSheetViewport } from '../core/visualViewport'
import { provePasskey } from '../core/webauthn'
import { WORDS } from '../core/words.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { codeInputProps, PasteCodeButton } from './codeEntry'
import card from './ConfirmDialog.module.css'
import { createForm, Field, FormNotice, SubmitButton } from './form'
import ErrorGlyph from './form/ErrorGlyph'
import formStyles from './form/Form.module.css'
import InfoTip from './InfoTip'
import { REAUTH } from './reauth.messages'
import styles from './ReauthDialog.module.css'
import steps from './SignInSteps.module.css'
import type { FieldErrors } from '../../../shared/refusal'
import type { ReauthQuestion } from '../core/reauth'
import type { Form } from './form'

/**
 * "Is it you?": asked before the account changes, when it has been more than ten minutes since the
 * session last proved who it is. core/reauth.ts opens it for any request the Worker refuses for
 * that, and sends the request again once it is answered.
 *
 * A passkey comes first, with the password under it. An account with neither (Google, or a code by
 * email) gets a code at the address it has, mailed when they ask for it: a sign-in code's limits
 * hold here too, three an hour. With two-step on, a password or an emailed code needs the
 * authenticator's code beside it, and a refusal does not say which of the two was wrong.
 *
 * Nothing that goes wrong shuts it: a passkey prompt that was closed, a wrong password, a code or a
 * challenge that ran out while it was open are said here, and the person tries again. Cancel,
 * Escape and a press outside answer no.
 */
export default function ReauthDialog() {
  useSheetViewport(() => reauthQuestion() !== null)
  // Keyed: another question is another dialog, with nothing typed in it.
  return (
    <Show when={reauthQuestion()} keyed>
      {(question) => <Asked question={question} />}
    </Show>
  )
}

/** What the person is answering with: a passkey prompt, a password, or a code by email. */
type Way = ReauthQuestion['methods'][number]

function Asked(props: { question: ReauthQuestion }) {
  const question = props.question
  const titleId = `reauth-title-${createUniqueId()}`
  const has = (way: Way) => question.methods.includes(way)
  const [way, setWay] = createSignal<Way>(question.methods[0])
  /** What went wrong outside a form, with the passkey or with mailing the code: what reads it. */
  const [problem, setProblem] = createSignal<(() => string) | null>(null)
  // Two-step can have been turned on since the question was put: the Worker then names the field.
  const [needsCode, setNeedsCode] = createSignal(question.twoStep)

  // ── A passkey ──────────────────────────────────────────────────────────────────────────────
  const [prompting, setPrompting] = createSignal(false)
  let prompt: AbortController | undefined
  const closePrompt = () => {
    prompt?.abort()
    prompt = undefined
    setPrompting(false)
  }
  onCleanup(closePrompt)

  const passkey = async () => {
    if (prompting()) return
    setProblem(null)
    setPrompting(true)
    const mine = new AbortController()
    prompt = mine
    const result = await provePasskey(mine.signal)
    if (prompt !== mine) return
    setPrompting(false)
    if (result.ok) question.settle(true)
    else if (result.notUsed) {
      setProblem(() => () => REAUTH.passkeyNotUsed(has('password') ? 'password' : 'none'))
    } else if (!result.aborted) setProblem(() => () => result.error)
  }

  const turnTo = (next: Way) => {
    closePrompt()
    setProblem(null)
    setWay(next)
  }

  const answer = (proved: boolean) => {
    closePrompt()
    question.settle(proved)
  }

  // ── A password, or a code by email ─────────────────────────────────────────────────────────
  /** Send a proof. A second factor the dialog did not know of gets its field, marked. */
  const prove = async (body: Record<string, string>) => {
    try {
      await apiPost('/api/auth/reauth', body)
    } catch (error) {
      if (error instanceof ApiError && error.fields.code) setNeedsCode(true)
      throw error
    }
  }
  const secondFactor = (code: string): Record<string, string> =>
    needsCode() ? { code: code.trim() } : {}
  const codeMissing = (code: string): FieldErrors =>
    needsCode() && code.trim() === '' ? { code: SIGN_IN_MESSAGES.secondFactor } : {}

  const password = createForm<{ password: string; code: string }>({
    initial: { password: '', code: '' },
    check: (values): FieldErrors => ({
      ...(values.password === '' ? { password: SIGN_IN_MESSAGES.password } : {}),
      ...codeMissing(values.code),
    }),
    send: (values) =>
      prove({ method: 'password', password: values.password, ...secondFactor(values.code) }),
    saved: () => {
      answer(true)
    },
    failure: () => FAILURE.didNotWork,
  })

  const email = createForm<{ emailCode: string; code: string }>({
    initial: { emailCode: '', code: '' },
    check: (values): FieldErrors => ({
      ...(values.emailCode.trim() === '' ? { emailCode: SIGN_IN_MESSAGES.emailCode } : {}),
      ...codeMissing(values.code),
    }),
    send: (values) =>
      prove({
        method: 'email',
        emailCode: values.emailCode.trim(),
        ...secondFactor(values.code),
      }),
    saved: () => {
      answer(true)
    },
    failure: () => FAILURE.didNotWork,
  })

  /** How many codes were mailed: none yet, the first, or a new one. */
  const [mailed, setMailed] = createSignal(0)
  const [mailing, setMailing] = createSignal(false)
  let emailCodeInput: HTMLInputElement | undefined
  const mailCode = async () => {
    if (mailing()) return
    setProblem(null)
    setMailing(true)
    try {
      await apiPost('/api/auth/reauth/email-code', {})
      email.reset({ emailCode: '', code: email.values.code })
      setMailed((n) => n + 1)
      emailCodeInput?.focus()
    } catch (error) {
      if (!isCancelled(error)) setProblem(() => () => plainMessage(error, FAILURE.didNotWork))
    } finally {
      setMailing(false)
    }
  }

  let pressedOutside = false
  return (
    <div
      class={card.overlay}
      // A press that began outside and ended there: selecting text in a field can end on it.
      onPointerDown={(e) => {
        pressedOutside = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (pressedOutside && e.target === e.currentTarget) answer(false)
      }}
    >
      <div
        ref={(el) => {
          dialogFocus(el, {
            // The first way to answer, not the (i) before it.
            first: () => el.querySelector<HTMLElement>('[data-first]'),
            onEscape: () => {
              answer(false)
            },
          })
        }}
        class={card.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-test-id="reauth-dialog"
      >
        <div class={styles.head}>
          <h2 class={card.title} id={titleId}>
            {REAUTH.title}
          </h2>
          <InfoTip text={REAUTH.why} label={REAUTH.aboutWhy} testId="reauth-info" />
        </div>

        <div role="alert" data-test-id="reauth-problem">
          <Show when={problem()}>
            <p class={formStyles.notice}>
              <ErrorGlyph />
              <span>{problem()?.()}</span>
            </p>
          </Show>
        </div>

        <Show when={way() === 'passkey'}>
          <div class={styles.ways}>
            <button
              type="button"
              data-first
              data-test-id="reauth-passkey"
              class={`${card.btnConfirm} ${styles.way}`}
              aria-disabled={prompting() ? 'true' : undefined}
              onClick={() => void passkey()}
            >
              {prompting() ? REAUTH.waitingForDevice : REAUTH.usePasskey}
            </button>
            <Show when={has('password')}>
              <button
                type="button"
                data-test-id="reauth-use-password"
                class={`${card.btnCancel} ${styles.way}`}
                onClick={() => {
                  turnTo('password')
                }}
              >
                {REAUTH.usePassword}
              </button>
            </Show>
          </div>
          <div class={card.actions}>
            <CancelButton
              onCancel={() => {
                answer(false)
              }}
            />
          </div>
        </Show>

        <Show when={way() === 'password'}>
          <FormNotice form={password} testId="reauth-error" />
          <form {...password.attrs}>
            <input
              class={styles.name}
              type="text"
              name="username"
              autocomplete="username"
              value={question.email}
              readOnly
              tabIndex={-1}
              aria-hidden="true"
            />
            <Field
              form={password}
              name="password"
              label={REAUTH.password}
              class={steps.field}
              floating
              reveal
            >
              {(control) => (
                <input
                  {...control}
                  ref={focusOnTurn}
                  data-test-id="reauth-password"
                  name="password"
                  value={password.values.password}
                  onInput={(e) => password.set('password', e.currentTarget.value)}
                  autocomplete="current-password"
                  class={steps.input}
                />
              )}
            </Field>
            <Show when={needsCode()}>
              <SecondFactor form={password} />
            </Show>
            <Show when={has('passkey')}>
              <p class={styles.other}>
                <button
                  type="button"
                  class={steps.link}
                  onClick={() => {
                    turnTo('passkey')
                    void passkey()
                  }}
                >
                  {REAUTH.usePasskey}
                </button>
              </p>
            </Show>
            <div class={card.actions}>
              <CancelButton
                onCancel={() => {
                  answer(false)
                }}
              />
              <SubmitButton
                data-test-id="reauth-confirm"
                busy={password.submitting()}
                busyLabel={REAUTH.checking}
                class={card.btnConfirm}
              >
                {REAUTH.confirm}
              </SubmitButton>
            </div>
          </form>
        </Show>

        <Show when={way() === 'email'}>
          <p class={styles.address} role="status">
            {mailed() === 0
              ? question.email
              : mailed() === 1
                ? REAUTH.codeSent({ email: question.email })
                : REAUTH.newCodeSent({ email: question.email })}
          </p>
          <Show
            when={mailed() > 0}
            fallback={
              <>
                <div class={styles.ways}>
                  <button
                    type="button"
                    data-first
                    data-test-id="reauth-email-send"
                    class={`${card.btnConfirm} ${styles.way}`}
                    aria-disabled={mailing() ? 'true' : undefined}
                    onClick={() => void mailCode()}
                  >
                    {mailing() ? REAUTH.sending : REAUTH.emailMeACode}
                  </button>
                </div>
                <div class={card.actions}>
                  <CancelButton
                    onCancel={() => {
                      answer(false)
                    }}
                  />
                </div>
              </>
            }
          >
            <FormNotice form={email} testId="reauth-error" />
            <form {...email.attrs}>
              <Field
                form={email}
                name="emailCode"
                label={REAUTH.codeFromEmail}
                class={steps.field}
                labelClass={steps.label}
              >
                {(control) => (
                  <input
                    {...control}
                    {...codeInputProps(
                      () => 'digits',
                      (value) => email.set('emailCode', value)
                    )}
                    ref={(el) => {
                      emailCodeInput = el
                      focusOnTurn(el)
                    }}
                    data-test-id="reauth-email-code"
                    placeholder="123456"
                    value={email.values.emailCode}
                    class={`${steps.input} ${steps.code}`}
                  />
                )}
              </Field>
              <PasteCodeButton
                kind="digits"
                set={(value) => email.set('emailCode', value)}
                input={() => emailCodeInput}
                testId="reauth-email-paste"
              />
              <Show when={needsCode()}>
                <SecondFactor form={email} />
              </Show>
              <p class={styles.other}>
                <button
                  type="button"
                  data-test-id="reauth-email-again"
                  class={steps.link}
                  aria-disabled={mailing() ? 'true' : undefined}
                  onClick={() => void mailCode()}
                >
                  {mailing() ? REAUTH.sending : REAUTH.sendNewCode}
                </button>
              </p>
              <div class={card.actions}>
                <CancelButton
                  onCancel={() => {
                    answer(false)
                  }}
                />
                <SubmitButton
                  data-test-id="reauth-confirm"
                  busy={email.submitting()}
                  busyLabel={REAUTH.checking}
                  class={card.btnConfirm}
                >
                  {REAUTH.confirm}
                </SubmitButton>
              </div>
            </form>
          </Show>
        </Show>
      </div>
    </div>
  )
}

/**
 * Focus a field that took the place of the button that was pressed, which is gone with its focus.
 * A dialog that opens on the field is dialogFocus's to focus: by then nothing in it had the focus.
 */
function focusOnTurn(el: HTMLInputElement): void {
  queueMicrotask(() => {
    const active = document.activeElement
    if (active === null || active === document.body) el.focus()
  })
}

function CancelButton(props: { onCancel: () => void }) {
  return (
    <button
      type="button"
      class={card.btnCancel}
      data-test-id="reauth-cancel"
      onClick={() => {
        props.onCancel()
      }}
    >
      {WORDS.cancel}
    </button>
  )
}

/** The second factor beside a password or an emailed code: the authenticator's, or a recovery code. */
function SecondFactor<T extends { code: string }>(props: { form: Form<T> }) {
  const form = props.form as unknown as Form<{ code: string }>
  let input: HTMLInputElement | undefined
  const set = (value: string) => {
    form.set('code', value)
  }
  return (
    <>
      <Field
        form={form}
        name="code"
        label={REAUTH.secondFactor}
        class={steps.field}
        labelClass={steps.label}
      >
        {(control) => (
          <input
            {...control}
            {...codeInputProps(() => 'either', set)}
            ref={input}
            data-test-id="reauth-code"
            placeholder="123456"
            value={form.values.code}
            class={`${steps.input} ${steps.recovery}`}
          />
        )}
      </Field>
      <PasteCodeButton kind="either" set={set} input={() => input} testId="reauth-code-paste" />
    </>
  )
}
