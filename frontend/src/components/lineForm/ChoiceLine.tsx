/**
 * A question answered by choosing one of a list. The row says what is chosen; a press opens the choices
 * under it (Choices.tsx), and one of them pressed is the answer and leads on to the next question.
 *
 * A letter typed on the shut row opens it at the choice that starts with it, and Escape shuts it.
 */
import { createSignal, createUniqueId, Show } from 'solid-js'
import { isTouchPrimary } from '../../utils/dialogFocus'
import { fieldParts } from '../form/fieldParts'
import Choices from './Choices'
import Line, { Asked } from './Line'
import { LINE } from './lineForm.messages'
import line from './lineForm.module.css'
import { useLines } from './lines'
import type { JSX } from 'solid-js'
import type { FieldName, Form, FormValues } from '../form'
import type { Choice, NewChoice } from './Choices'
import type { AskedLine } from './Line'

export interface ChoiceLineProps<T extends FormValues> extends AskedLine {
  form: Form<T>
  name: FieldName<T>
  value: string
  onInput: (value: string) => void
  choices: readonly Choice[]
  look?: 'track' | 'rows' | 'rounds' | 'marks'
  /** It can be answered with nothing: the word for that, or `true` for "None". */
  none?: string | true
  add?: NewChoice
  /** In the place of the choices while there are none: "Loading accounts…". */
  empty?: JSX.Element
  /** Under its row: that its choices did not load. Handed the row, to give the focus to once it is gone. */
  foot?: (row: () => HTMLElement) => JSX.Element
  disabled?: boolean
  id?: string
}

export default function ChoiceLine<T extends FormValues>(props: ChoiceLineProps<T>): JSX.Element {
  const lines = useLines()
  const parts = fieldParts(props)
  const listId = `choices-${createUniqueId()}`
  const touch = isTouchPrimary()
  let control!: HTMLButtonElement
  /** The one made here, until the page's own list has it. */
  const [made, setMade] = createSignal<Choice | null>(null)
  /** What was typed on the shut row, for the list to start from. */
  const [typed, setTyped] = createSignal('')
  /** "None" was chosen: an answer like the others, though the form holds nothing for it. */
  const [without, setWithout] = createSignal(false)
  const none = () => (props.none === true ? LINE.none : props.none)
  const chosen = () =>
    props.choices.find((choice) => choice.value === props.value) ??
    (made()?.value === props.value ? made() : null)
  // A choice for '' ("From its name") is an answer from the start, unlike `none`.
  const answered = () =>
    props.value !== '' || chosen() !== null || (without() && none() !== undefined)
  /** What stands in its circle: the icon of what is chosen, or its colour. */
  const Mark = () => (
    <Show when={chosen()?.dot} fallback={chosen()?.icon?.() ?? props.icon}>
      {(colour) => <i style={{ background: colour() }} />}
    </Show>
  )
  const said = () => chosen()?.label ?? (props.value === '' && answered() ? none() : '')
  const open = () => lines.open() === props.name

  const choose = (value: string) => {
    setWithout(value === '')
    if (value !== props.value) props.onInput(value)
    lines.answered(props.name)
  }

  return (
    <Line
      name={props.name}
      icon={<Mark />}
      answered={answered()}
      optional={props.optional}
      keeps={props.keeps}
      parts={parts}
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
        const first = touch ? null : list?.querySelector<HTMLElement>('input, [tabindex="0"]')
        ;(first ?? control).focus({ preventScroll: true })
      }}
      panel={() => (
        <Choices
          id={listId}
          labelledBy={parts.labelId}
          chosen={answered() ? [props.value] : []}
          choices={props.choices}
          look={props.look ?? 'rows'}
          none={none()}
          add={props.add}
          empty={props.empty}
          testId={props.testId}
          typed={typed()}
          onChoose={choose}
          onMade={(choice) => {
            setMade(choice)
            choose(choice.value)
          }}
        />
      )}
    >
      <button
        ref={control}
        type="button"
        id={parts.controlId}
        class={`${line.row} ${line.pressed}`}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-controls={open() ? listId : undefined}
        aria-labelledby={parts.labelId}
        aria-invalid={parts.message() === undefined ? undefined : 'true'}
        aria-describedby={parts.describedBy()}
        aria-required={(props.required ?? props.optional !== true) || undefined}
        disabled={props.disabled}
        data-test-id={props.testId}
        data-value={props.value}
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
        <Asked id={parts.labelId} silent>
          {props.label}
        </Asked>
        <span class={line.value}>
          {said()}
          <Show when={props.look === 'rows' && chosen()?.group}>
            {(group) => (
              <>
                {' '}
                <span class={line.within}>{group()}</span>
              </>
            )}
          </Show>
        </span>
      </button>
    </Line>
  )
}
