/**
 * A question answered with as many of a list as one likes: the tags of a transaction. The row says which
 * they are; a press opens the list under it (Choices.tsx), where each is put on and taken off again. It
 * leads nowhere by itself: only who fills it in knows when they have enough.
 */
import { createSignal, createUniqueId, For, Show } from 'solid-js'
import { isTouchPrimary } from '../../utils/dialogFocus'
import Choices from './Choices'
import styles from './choices.module.css'
import Line, { Asked } from './Line'
import line from './lineForm.module.css'
import { useLines } from './lines'
import type { JSX } from 'solid-js'
import type { Choice, NewChoice } from './Choices'
import type { AskedLine } from './Line'

export interface SeveralLineProps extends Omit<AskedLine, 'required'> {
  name: string
  /** What is chosen, in the order it was. */
  chosen: readonly string[]
  onInput: (chosen: readonly string[]) => void
  choices: readonly Choice[]
  add?: NewChoice
  /** In the place of the choices while there are none. */
  empty?: JSX.Element
  /** Under its row: that they did not load. Handed the row, to give the focus to once it is gone. */
  foot?: (row: () => HTMLElement) => JSX.Element
  disabled?: boolean
}

export default function SeveralLine(props: SeveralLineProps): JSX.Element {
  const lines = useLines()
  const listId = `choices-${createUniqueId()}`
  const labelId = `${listId}-label`
  const touch = isTouchPrimary()
  let control!: HTMLButtonElement
  /** What was typed on the shut row, for the list to start from. */
  const [typed, setTyped] = createSignal('')
  const open = () => lines.open() === props.name
  const answers = () =>
    props.chosen.flatMap((value) => props.choices.find((choice) => choice.value === value) ?? [])

  return (
    <Line
      name={props.name}
      icon={props.icon}
      answered={props.chosen.length > 0}
      optional={props.optional}
      hint={props.hint}
      info={props.info}
      infoTestId={props.infoTestId}
      foot={
        <Show when={props.foot}>
          <div class={line.foot}>{props.foot?.(() => control)}</div>
        </Show>
      }
      focus={(inside) => {
        const list = inside ? document.getElementById(listId) : null
        // It asks for the first one's name already.
        if (list?.contains(document.activeElement)) return
        const first = touch
          ? null
          : list?.querySelector<HTMLElement>('input, [tabindex="0"], [data-new]')
        ;(first ?? control).focus({ preventScroll: true })
      }}
      panel={() => (
        <Choices
          id={listId}
          labelledBy={labelId}
          chosen={props.chosen}
          several
          choices={props.choices}
          look="pills"
          add={props.add}
          empty={props.empty}
          testId={props.testId}
          typed={typed()}
          onChoose={(value) => {
            props.onInput(
              props.chosen.includes(value)
                ? props.chosen.filter((one) => one !== value)
                : [...props.chosen, value]
            )
          }}
          onMade={(choice) => {
            if (!props.chosen.includes(choice.value)) props.onInput([...props.chosen, choice.value])
          }}
        />
      )}
    >
      <button
        ref={control}
        type="button"
        class={`${line.row} ${line.pressed}`}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-controls={open() ? listId : undefined}
        aria-labelledby={labelId}
        disabled={props.disabled}
        data-test-id={props.testId}
        data-value={props.chosen.join(',')}
        onClick={() => {
          setTyped('')
          lines.toggle(props.name)
        }}
        onKeyDown={(event) => {
          const letter =
            event.key.length === 1 &&
            event.key !== ' ' &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          if (!letter && event.key !== 'ArrowDown') return
          event.preventDefault()
          setTyped(letter ? event.key : '')
          lines.go(props.name)
        }}
      >
        <Asked id={labelId} silent>
          {props.label}
        </Asked>
        <span class={line.value}>
          <For each={answers()}>
            {(choice) => (
              <span class={styles.one}>
                <Show when={choice.dot}>
                  <i style={{ background: choice.dot }} aria-hidden="true" />
                </Show>
                {choice.label}
              </span>
            )}
          </For>
        </span>
      </button>
    </Line>
  )
}
