/**
 * The receipt of a transaction, on the form's line: a press picks a file, and once there is one its name
 * opens it, with a picture of it for one that is a picture. A free account is told what it is part of.
 */
import { Show } from 'solid-js'
import { Line, LineIcon, lineStyles } from '../../components/lineForm'
import { TX_SHEET } from './transactionSheet.messages'
import styles from './TransactionSheet.module.css'

export interface ReceiptLineProps {
  /** The file's name, or null while there is none. */
  file: string | null
  /** Where its picture is, for one that is a picture. */
  picture: string | null
  /** Opens a saved one. */
  onView?: () => void
  onFile: (event: Event) => void
  onRemove: () => void
  /** Not part of the person's plan. */
  locked: boolean
  /** It can only be looked at. */
  disabled: boolean
}

export default function ReceiptLine(props: ReceiptLineProps) {
  let input: HTMLInputElement | undefined
  let link: HTMLAnchorElement | undefined
  const Picker = () => (
    <input
      ref={input}
      type="file"
      class={styles.file}
      accept="image/*,.pdf"
      onChange={(event) => {
        props.onFile(event)
      }}
    />
  )
  return (
    <Line
      name="receipt"
      icon={<LineIcon name="receipt" />}
      answered={props.file !== null}
      optional
      // Pressed under the line ("Receipt"), it asks for the file right away.
      focus={() => {
        if (props.locked) link?.focus()
        else input?.click()
      }}
    >
      <Show
        when={props.file}
        fallback={
          <Show
            when={!props.locked}
            fallback={
              <div class={`${lineStyles.row} ${lineStyles.fact}`}>
                <span class={lineStyles.value}>{TX_SHEET.receipt}</span>
                <a
                  ref={link}
                  class={lineStyles.act}
                  href="#settings"
                  data-test-id="tx-receipt-locked"
                >
                  {TX_SHEET.receiptsLocked}
                </a>
              </div>
            }
          >
            <label
              class={`${lineStyles.row} ${lineStyles.pressed} ${styles.addFile}`}
              data-test-id="tx-receipt-label"
            >
              <span class={lineStyles.value}>{TX_SHEET.addReceipt}</span>
              <Picker />
            </label>
          </Show>
        }
      >
        {(file) => (
          <div class={`${lineStyles.row} ${lineStyles.fact}`}>
            <Show when={props.picture}>
              {(url) => <img src={url()} alt="" class={styles.picture} />}
            </Show>
            <Show
              when={props.onView}
              fallback={<span class={`${lineStyles.value} ${styles.name}`}>{file()}</span>}
            >
              <button
                type="button"
                class={`${lineStyles.value} ${lineStyles.link} ${styles.name} ${styles.view}`}
                aria-label={TX_SHEET.viewReceipt({ name: file() })}
                data-test-id="tx-receipt-view"
                onClick={() => props.onView?.()}
              >
                {file()}
              </button>
            </Show>
            <Show when={!props.disabled}>
              <Show when={!props.locked}>
                <label
                  class={`${lineStyles.act} ${styles.replace}`}
                  data-test-id="tx-receipt-label"
                >
                  {TX_SHEET.replaceReceipt}
                  <Picker />
                </label>
              </Show>
              <button
                type="button"
                class={styles.remove}
                aria-label={TX_SHEET.removeReceipt}
                data-test-id="tx-receipt-remove"
                onClick={() => {
                  props.onRemove()
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    d="M6 6l12 12M18 6L6 18"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                  />
                </svg>
              </button>
            </Show>
          </div>
        )}
      </Show>
    </Line>
  )
}
