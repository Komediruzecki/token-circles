/**
 * A question answered with a day: pressed in the calendar that opens under it, or typed as people write
 * one ("15", "15 dec", "12/25", core/typedDate.ts). On a phone the calendar stands in for the keyboard.
 *
 * What it shows is the day in words, 1 Dec 2026; the form holds YYYY-MM-DD. What is typed and names no day
 * stays as it was typed and goes to the form as it is, whose check says what is wrong with it.
 */
import { createSignal, createUniqueId } from 'solid-js'
import { addDays } from '../../../../shared/calendarMonths'
import { calendarDay, formatDate } from '../../../../shared/dateFormat'
import { readTypedDate } from '../../core/typedDate'
import { isTouchPrimary } from '../../utils/dialogFocus'
import { localToday } from '../../utils/period'
import { fieldParts } from '../form/fieldParts'
import Calendar from './Calendar'
import Line, { Asked } from './Line'
import { LINE } from './lineForm.messages'
import styles from './lineForm.module.css'
import { useLines } from './lines'
import type { JSX } from 'solid-js'
import type { FieldName, Form, FormValues } from '../form'
import type { AskedLine } from './Line'

export interface DateLineProps<T extends FormValues> extends AskedLine {
  form: Form<T>
  name: FieldName<T>
  /** The day the form holds, YYYY-MM-DD, '' for none. */
  value: string
  /** `last` when it was chosen as "Last day": for a form that can keep to the last day of every month. */
  onInput: (value: string, last?: boolean) => void
  /** Which days its calendar offers: ahead for what falls due, behind for what happened, far for years. */
  looks: 'ahead' | 'behind' | 'far'
  /** It comes again on this day of every month, and the form keeps nothing but the day (Calendar.tsx). */
  everyMonth?: boolean
  /** Its own days to offer, after today. */
  days?: readonly string[]
  /** Fields the day answers too: what is wrong with one is said here. */
  speaksFor?: () => readonly FieldName<T>[]
  disabled?: boolean
  id?: string
}

/** A key that puts something into a field, or takes it out. */
const writes = (event: KeyboardEvent) =>
  !(event.ctrlKey || event.metaKey || event.altKey) &&
  (event.key.length === 1 || event.key === 'Backspace' || event.key === 'Delete')

export default function DateLine<T extends FormValues>(props: DateLineProps<T>): JSX.Element {
  const lines = useLines()
  const parts = fieldParts(props)
  const gridId = `date-${createUniqueId()}`
  const touch = isTouchPrimary()
  let control!: HTMLInputElement
  /** It has just taken the focus: what is typed now is another day, not more of this one. */
  let fresh = false
  /** A mouse is down on it. */
  let pressed = false
  /** The day that is being typed over: the form has the typed one as soon as it can be read. */
  let before = ''
  /** What is being typed, or null while the field shows the day it holds. */
  const [typed, setTyped] = createSignal<string | null>(null)
  const open = () => lines.open() === props.name

  const read = (text: string) => {
    const today = localToday()
    return readTypedDate(text, {
      today,
      looks: props.looks,
      insteadOf: calendarDay(before) ? before : undefined,
      words: {
        [LINE.today.toLowerCase()]: today,
        [LINE.yesterday.toLowerCase()]: addDays(today, -1),
        [LINE.tomorrow.toLowerCase()]: addDays(today, 1),
      },
    })
  }
  /** What was typed is done with: the day it names, or the words themselves for the form to refuse. */
  const settleTyped = () => {
    const text = typed()?.trim()
    if (text === undefined) return
    const day = text === '' ? '' : read(text)
    setTyped(text !== '' && day === '' ? text : null)
    const value = day || text
    if (value !== props.value) props.onInput(value)
  }
  const choose = (day: string, last?: boolean) => {
    setTyped(null)
    if (day !== props.value || last) props.onInput(day, last)
    lines.answered(props.name)
  }

  return (
    <Line
      name={props.name}
      icon={props.icon}
      answered={(typed() ?? props.value) !== ''}
      optional={props.optional}
      parts={parts}
      hint={props.hint}
      info={props.info}
      infoTestId={props.infoTestId}
      focus={() => {
        control.focus({ preventScroll: true })
      }}
      panel={() => (
        <Calendar
          id={gridId}
          labelledBy={parts.labelId}
          value={calendarDay(props.value) ? props.value : ''}
          looks={props.looks}
          everyMonth={props.everyMonth}
          days={props.days}
          testId={props.testId ? `${props.testId}-calendar` : undefined}
          onChoose={choose}
        />
      )}
    >
      <label class={styles.row} for={parts.controlId}>
        <Asked id={parts.labelId}>{props.label}</Asked>
        <input
          ref={control}
          id={parts.controlId}
          class={`tc-bare ${styles.field}`}
          data-allow-large-font=""
          type="text"
          role="combobox"
          aria-haspopup="grid"
          aria-expanded={open()}
          aria-controls={open() ? gridId : undefined}
          aria-invalid={parts.message() === undefined ? undefined : 'true'}
          aria-describedby={parts.describedBy()}
          required={props.required ?? props.optional !== true}
          disabled={props.disabled}
          autocomplete="off"
          // The calendar is there to press: no keyboard over it.
          inputmode={touch ? 'none' : undefined}
          data-test-id={props.testId}
          data-value={props.value}
          value={typed() ?? formatDate(props.value, 'day')}
          onPointerDown={(event) => {
            // The other button's press ends in a menu, whose Paste is to take the day's place.
            pressed = event.button === 0
          }}
          onClick={(event) => {
            pressed = false
            // The press that brought the focus has just put the caret in the middle of the day.
            if (fresh && !touch) {
              event.currentTarget.select()
              fresh = false
            }
            // With a mouse a second press puts the caret somewhere; a finger's shuts it again.
            if (!open() || touch) lines.toggle(props.name)
          }}
          onFocus={(event) => {
            fresh = true
            // Under a finger an iPhone puts its handles on what is selected. The first key does it then.
            // Under a mouse it waits for the click: Safari puts the caret back after one sooner than that.
            if (!touch && !pressed) event.currentTarget.select()
          }}
          onInput={(event) => {
            fresh = false
            const text = event.currentTarget.value
            if (typed() === null) before = props.value
            setTyped(text)
            const day = text.trim() === '' ? '' : read(text)
            // As far as it can be read the form has it, and the calendar goes along.
            if ((day !== '' || text.trim() === '') && day !== props.value) props.onInput(day)
          }}
          onBlur={() => {
            pressed = false
            settleTyped()
          }}
          onKeyDown={(event) => {
            if (touch && fresh && writes(event)) event.currentTarget.select()
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              settleTyped()
              if (!open()) lines.toggle(props.name)
              document.getElementById(gridId)?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
            } else if (event.key === 'Enter') {
              settleTyped()
              const next = lines.next(props.name)
              if (next === undefined) {
                lines.shut()
                return
              }
              event.preventDefault()
              lines.go(next)
            }
          }}
        />
      </label>
    </Line>
  )
}
