/** A question of yes or no: the whole row turns it. */
import SwitchFace from '../SwitchFace'
import Line from './Line'
import styles from './lineForm.module.css'
import type { JSX } from 'solid-js'
import type { AskedLine } from './Line'

export interface SwitchLineProps extends Omit<AskedLine, 'optional'> {
  name: string
  on: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
}

export default function SwitchLine(props: SwitchLineProps): JSX.Element {
  let control!: HTMLButtonElement
  return (
    <Line
      name={props.name}
      icon={props.icon}
      answered={props.on}
      optional
      hint={props.hint}
      info={props.info}
      infoTestId={props.infoTestId}
      infoBeside={props.label}
      focus={() => {
        control.focus({ preventScroll: true })
      }}
    >
      <button
        ref={control}
        type="button"
        role="switch"
        class={`${styles.row} ${styles.pressed}`}
        aria-checked={props.on}
        disabled={props.disabled}
        data-test-id={props.testId}
        onClick={() => {
          props.onChange(!props.on)
        }}
      >
        <span class={styles.value}>{props.label}</span>
        <SwitchFace on={props.on} />
      </button>
    </Line>
  )
}
