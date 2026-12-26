/**
 * The sheet Balance check and Update value are: what one account comes to, its dated lines, and one
 * button at the foot. The title and the foot stay where they are and the rest scrolls between them. On
 * a phone it comes up from the bottom.
 *
 * A form of the sheet opens in place among its lines (`openInPlace`). While it does, the foot is that
 * form's own: Cancel and Save (`FormFoot`).
 */
import { createUniqueId } from 'solid-js'
import { shortSymbol } from '../../../shared/i18n/format'
import { SubmitButton } from '../components/form'
import { getLocalCurrency } from '../core/shownCurrency'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { pressBeside } from '../utils/pressBeside'
import styles from './BalanceCheck.module.css'
import type { JSX } from 'solid-js'
import type { FieldControl, Form, FormValues } from '../components/form'

export function AccountSheet(props: {
  title: string
  /** The account's name, on one line under the title. */
  account: string
  /** The sheet's data-test-id. The cross's is the same with `-close`. */
  testId: string
  onClose: () => void
  /** Its one button, in a `styles.foot`, or a FormFoot. */
  foot: JSX.Element
  children: JSX.Element
}) {
  useSheetViewport(() => true)
  const id = createUniqueId()
  return (
    <div
      class={styles.overlay}
      {...pressBeside(() => {
        props.onClose()
      })}
    >
      <div
        ref={(el) => {
          dialogFocus(el, {
            onEscape: () => {
              props.onClose()
            },
          })
        }}
        class={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        data-test-id={props.testId}
      >
        <div class={styles.head}>
          <div class={styles.titles}>
            <h2 id={`${id}-title`} class={styles.title}>
              {props.title}
            </h2>
            <p class={styles.accountName} title={props.account}>
              {props.account}
            </p>
          </div>
          <button
            type="button"
            class={styles.close}
            aria-label={WORDS.close}
            data-test-id={`${props.testId}-close`}
            onClick={() => {
              props.onClose()
            }}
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
        <div class={styles.body}>{props.children}</div>
        {props.foot}
      </div>
    </div>
  )
}

/**
 * A field for an amount. The sign of the currency it counts in stands in it, which is the profile's main one
 * whatever the account's bank keeps it in.
 */
export function MoneyInput(props: {
  control: FieldControl
  value: string
  onInput: (value: string) => void
  placeholder: string
  testId: string
  ref?: (el: HTMLInputElement) => void
}) {
  const sign = () => shortSymbol(getLocalCurrency())
  const signId = createUniqueId()
  return (
    <span class={styles.money} style={{ '--sign': sign().length }}>
      <span id={signId} class={styles.sign} data-sign="" aria-hidden="true">
        {sign()}
      </span>
      <input
        {...props.control}
        // Hidden where it stands, and said with the field.
        aria-describedby={[signId, props.control['aria-describedby']].filter(Boolean).join(' ')}
        ref={(el) => props.ref?.(el)}
        class={styles.input}
        type="text"
        inputmode="decimal"
        autocomplete="off"
        placeholder={props.placeholder}
        value={props.value}
        onInput={(e) => {
          props.onInput(e.currentTarget.value)
        }}
        data-test-id={props.testId}
      />
    </span>
  )
}

/** The foot while a form of the sheet is open. */
export function FormFoot<T extends FormValues>(props: {
  form: Form<T>
  /** The id of the `<form>`, which stands among the sheet's lines. */
  formId: string
  saveTestId: string
  onCancel: () => void
}) {
  return (
    <div class={styles.foot}>
      <button
        type="button"
        class={styles.word}
        onClick={() => {
          props.onCancel()
        }}
      >
        {WORDS.cancel}
      </button>
      <SubmitButton
        form={props.formId}
        busy={props.form.submitting()}
        class={styles.main}
        data-test-id={props.saveTestId}
      >
        {WORDS.save}
      </SubmitButton>
    </div>
  )
}

/**
 * The `ref` of a form that opens among the sheet's lines: in sight, with focus in its first field.
 * Escape shuts it and not the sheet, and focus then goes back to what opened it, or to `returnTo`
 * where the foot took that button's place.
 */
export function openInPlace(
  form: HTMLFormElement,
  onEscape: () => void,
  returnTo: () => HTMLElement | undefined
) {
  dialogFocus(form, { inPlace: true, onEscape, returnTo })
  // After the focus above, which on a phone doesn't scroll.
  queueMicrotask(() => {
    form.scrollIntoView?.({ block: 'nearest' })
  })
}
