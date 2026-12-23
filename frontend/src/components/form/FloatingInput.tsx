/**
 * An input that belongs to no form (a filter, an option of an import), in the box the sign-in fields
 * use: its label stands where the value will go and moves to the box's top edge once the box has
 * focus or a value (Form.module.css). A form's input is a `Field` with `floating`.
 *
 * A date's label is always at the top edge. Most browsers draw "mm/dd/yyyy" in an empty date, which
 * leaves the label no empty box to stand in.
 */
import { createUniqueId } from 'solid-js'
import styles from './Form.module.css'

export interface FloatingInputProps {
  label: string
  /** 'text' unless told otherwise. A date's value is YYYY-MM-DD, or '' for none. */
  type?: 'text' | 'date'
  inputmode?: 'decimal'
  value: string
  onInput?: (value: string) => void
  /** Once the person is done with the box, for one that rewrites other fields. */
  onChange?: (value: string) => void
  testId?: string
}

export default function FloatingInput(props: FloatingInputProps) {
  const id = createUniqueId()
  return (
    <div
      class={`${styles.box} ${styles.floating} ${styles.ownBox}`}
      data-filled={props.type === 'date' || props.value !== '' ? 'true' : undefined}
    >
      <input
        id={id}
        type={props.type ?? 'text'}
        inputmode={props.inputmode}
        autocomplete="off"
        placeholder={props.type === 'date' ? undefined : ' '}
        value={props.value}
        data-test-id={props.testId}
        onInput={(e) => props.onInput?.(e.currentTarget.value)}
        onChange={(e) => props.onChange?.(e.currentTarget.value)}
      />
      <label for={id} class={styles.floatLabel}>
        {props.label}
      </label>
    </div>
  )
}
