/**
 * The dialog a form is filled in: its title, the questions, and at its foot the one button that sends them,
 * with Cancel as a word beside it. On a phone it comes up from the foot of the screen and stands on the
 * keyboard. Drawn while it is open: the page puts it in a `<Show>`.
 *
 * Its head and its foot stay where they are; only the questions scroll. It is as high as they are, and goes
 * up and down with what opens under them (glide.ts); a long form keeps one height (`steady`).
 *
 * With `side` it stands at the right edge on a PC, as high as the window, beside the list it belongs to.
 */
import { onCleanup, onMount, Show } from 'solid-js'
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import { pressBeside } from '../../utils/pressBeside'
import FormNotice from '../form/FormNotice'
import SubmitButton from '../form/SubmitButton'
import styles from './formDialog.module.css'
import { glide } from './glide'
import type { JSX } from 'solid-js'
import type { Form, FormValues } from '../form'

export interface FormDialogProps<T extends FormValues> {
  form: Form<T>
  title: string
  /** The title's id, where something outside names it. */
  titleId: string
  titleTestId?: string
  testId?: string
  overlayTestId?: string
  noticeTestId?: string
  /** What the cross is called: "Close bill dialog". */
  closeLabel: string
  closeTestId?: string
  cancelTestId?: string
  onClose: () => void
  /** What the button at its foot says, and while it saves. */
  submit: string
  savingLabel?: string
  submitTestId?: string
  /** Beside the title: whose it is. */
  beside?: JSX.Element
  /** Beside the cross: the menu of what is done once in a while (SheetMenu). */
  menu?: JSX.Element
  /** So many questions that it fills a phone's screen with one of them open: it is that high from the start. */
  steady?: boolean
  /** Beside the list it belongs to on a PC, not over the middle of it. */
  side?: boolean
  /** Nothing in it can be changed: its foot has Close, and nothing to send. */
  locked?: boolean
  /** What names the dialog, when that is not its title. */
  labelledBy?: string
  /** What Escape does, when that is not to close it. */
  onEscape?: () => void
  /** Where the focus goes as it shuts, when what opened it has gone. */
  returnTo?: () => HTMLElement | null | undefined
  ref?: (el: HTMLDivElement) => void
  /** Draws the sheet's own content into something else: the alternatives that take its place. */
  within?: (content: () => JSX.Element) => JSX.Element
  children: JSX.Element
}

export default function FormDialog<T extends FormValues>(props: FormDialogProps<T>): JSX.Element {
  useSheetViewport(() => true)
  let sheet!: HTMLDivElement
  let ground!: HTMLSpanElement
  let head!: HTMLDivElement
  let body!: HTMLDivElement
  let foot!: HTMLDivElement
  onMount(() => {
    onCleanup(glide(sheet, () => ({ ground, head, body, foot })))
  })
  const content = () => (
    <form class={styles.form} {...props.form.attrs}>
      <div ref={head} class={styles.head}>
        <h2 id={props.titleId} class={styles.title} data-test-id={props.titleTestId}>
          {props.title}
        </h2>
        {props.beside}
        <span class={styles.tools}>
          {props.menu}
          <button
            type="button"
            class={styles.close}
            aria-label={props.closeLabel}
            data-test-id={props.closeTestId}
            onClick={() => {
              props.onClose()
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                fill="none"
                stroke="currentColor"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </span>
      </div>
      <div ref={body} class={styles.body}>
        <FormNotice form={props.form} testId={props.noticeTestId} />
        {props.children}
      </div>
      <div ref={foot} class={styles.foot}>
        <button
          type="button"
          class={styles.cancel}
          data-test-id={props.cancelTestId}
          onClick={() => {
            props.onClose()
          }}
        >
          {props.locked ? WORDS.close : WORDS.cancel}
        </button>
        <Show when={!props.locked}>
          <SubmitButton
            class={styles.submit}
            data-test-id={props.submitTestId}
            busy={props.form.submitting()}
            savingLabel={props.savingLabel}
          >
            {props.submit}
          </SubmitButton>
        </Show>
      </div>
    </form>
  )
  return (
    <div
      class={styles.overlay}
      classList={{ [styles.side]: props.side === true }}
      data-test-id={props.overlayTestId}
      {...pressBeside(() => {
        props.onClose()
      })}
    >
      <div
        ref={(el) => {
          sheet = el
          props.ref?.(el)
          dialogFocus(el, {
            onEscape: () => {
              if (props.onEscape) props.onEscape()
              else props.onClose()
            },
            returnTo: () => props.returnTo?.(),
          })
        }}
        class={styles.dialog}
        classList={{ [styles.steady]: props.steady === true }}
        // A message stands clear of a sheet at the side (Toast.module.css).
        data-side-sheet={props.side ? '' : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={props.labelledBy ?? props.titleId}
        data-test-id={props.testId}
      >
        <span ref={ground} class={styles.ground} aria-hidden="true" />
        {props.within ? props.within(content) : content()}
      </div>
    </div>
  )
}
