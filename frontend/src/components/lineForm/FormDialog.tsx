/**
 * The dialog a form is filled in: its title, the questions, and at its foot the one button that sends them,
 * with Cancel as a word beside it. On a phone it comes up from the foot of the screen and stands on the
 * keyboard. Drawn while it is open: the page puts it in a `<Show>`.
 *
 * Its head and its foot stay where they are; only the questions scroll.
 */
import { useSheetViewport } from '../../core/visualViewport'
import { WORDS } from '../../core/words.messages'
import { dialogFocus } from '../../utils/dialogFocus'
import FormNotice from '../form/FormNotice'
import SubmitButton from '../form/SubmitButton'
import styles from './formDialog.module.css'
import type { JSX } from 'solid-js'
import type { Form, FormValues } from '../form'

export interface FormDialogProps<T extends FormValues> {
  form: Form<T>
  title: string
  /** The title's id, where something outside names it. */
  titleId: string
  titleTestId?: string
  testId?: string
  noticeTestId?: string
  /** What the cross is called: "Close bill dialog". */
  closeLabel: string
  onClose: () => void
  /** What the button at its foot says, and while it saves. */
  submit: string
  savingLabel?: string
  submitTestId?: string
  /** Beside the title: whose it is. */
  beside?: JSX.Element
  /** Beside the cross: the menu of what is done once in a while (SheetMenu). */
  menu?: JSX.Element
  /** Its questions open something under them: it keeps one height while they do. */
  steady?: boolean
  /** What names the dialog, when that is not its title. */
  labelledBy?: string
  /** What Escape does, when that is not to close it. */
  onEscape?: () => void
  ref?: (el: HTMLDivElement) => void
  /** Draws the sheet's own content into something else: the alternatives that take its place. */
  within?: (content: () => JSX.Element) => JSX.Element
  children: JSX.Element
}

export default function FormDialog<T extends FormValues>(props: FormDialogProps<T>): JSX.Element {
  useSheetViewport(() => true)
  const content = () => (
    <form class={styles.form} {...props.form.attrs}>
      <div class={styles.head}>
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
      <div class={styles.body}>
        <FormNotice form={props.form} testId={props.noticeTestId} />
        {props.children}
      </div>
      <div class={styles.foot}>
        <button
          type="button"
          class={styles.cancel}
          onClick={() => {
            props.onClose()
          }}
        >
          {WORDS.cancel}
        </button>
        <SubmitButton
          class={styles.submit}
          data-test-id={props.submitTestId}
          busy={props.form.submitting()}
          savingLabel={props.savingLabel}
        >
          {props.submit}
        </SubmitButton>
      </div>
    </form>
  )
  return (
    <div
      class={styles.overlay}
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose()
      }}
    >
      <div
        ref={(el) => {
          props.ref?.(el)
          dialogFocus(el, {
            onEscape: () => {
              if (props.onEscape) props.onEscape()
              else props.onClose()
            },
          })
        }}
        class={styles.dialog}
        classList={{ [styles.steady]: props.steady === true }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={props.labelledBy ?? props.titleId}
        data-test-id={props.testId}
      >
        {props.within ? props.within(content) : content()}
      </div>
    </div>
  )
}
