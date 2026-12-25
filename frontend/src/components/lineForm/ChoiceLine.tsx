/**
 * A question answered by choosing one of a list. The row says what is chosen; a press opens the choices
 * under it, and one of them pressed is the answer and leads on to the next question.
 *
 * Three looks: `track`, a few short words beside each other; `rows`, a line each, with a figure at its end;
 * `rounds`, circles with an icon. More than a dozen choices have a field to find one by its name.
 *
 * A keyboard gets what a menu of the browser gives: a letter opens it and goes to the choice that starts
 * with it, the arrows walk the choices, Enter takes one, Escape shuts it.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { isTouchPrimary } from '../../utils/dialogFocus'
import ErrorGlyph from '../form/ErrorGlyph'
import { fieldParts } from '../form/fieldParts'
import styles from './choices.module.css'
import Line, { Asked } from './Line'
import { LINE } from './lineForm.messages'
import line from './lineForm.module.css'
import LineIcon from './lineIcons'
import { useLines } from './lines'
import type { JSX } from 'solid-js'
import type { FieldName, Form, FormValues } from '../form'
import type { AskedLine } from './Line'

/** So many choices are found with the eye. More have a field to find one by its name. */
const AT_A_GLANCE = 12
/** The letters typed within this time are one word to find a choice by. */
const WORD_MS = 600

export interface Choice {
  value: string
  label: string
  /** At the end of its row: a balance. */
  figure?: string
  /** Its icon, for `rounds`, and for the circle of the line once it is chosen. */
  icon?: () => JSX.Element
  /** Under another one: a category inside a category. */
  within?: boolean
}

/** The last of the choices, which makes a new one of a name. */
export interface NewChoice {
  /** Its word: "New". */
  label?: string
  /** What its field asks for: "Name of the category". */
  ask: string
  /** Makes it. Answers with its value, or with why not, in words for the field: an empty name's too. */
  make: (name: string) => Promise<{ value: string } | { refused: string }>
  testId?: string
}

export interface ChoiceLineProps<T extends FormValues> extends AskedLine {
  form: Form<T>
  name: FieldName<T>
  value: string
  onInput: (value: string) => void
  choices: readonly Choice[]
  look?: 'track' | 'rows' | 'rounds'
  /** It can be answered with nothing: the word for that, or `true` for "None". */
  none?: string | true
  add?: NewChoice
  disabled?: boolean
  id?: string
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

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
  const answered = () => props.value !== '' || (without() && none() !== undefined)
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
      icon={chosen()?.icon?.() ?? props.icon}
      answered={answered()}
      optional={props.optional}
      parts={parts}
      hint={props.hint}
      info={props.info}
      infoTestId={props.infoTestId}
      focus={(inside) => {
        const target = inside && !touch ? document.getElementById(listId) : null
        const first = target?.querySelector<HTMLElement>('input, [tabindex="0"]')
        ;(first ?? control).focus({ preventScroll: true })
      }}
      panel={() => (
        <Choices
          id={listId}
          labelledBy={parts.labelId}
          value={answered() ? props.value : undefined}
          choices={props.choices}
          look={props.look ?? 'rows'}
          none={none()}
          add={props.add}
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
        <span class={line.value}>{said()}</span>
      </button>
    </Line>
  )
}

function Choices(props: {
  id: string
  labelledBy: string
  /** What is chosen: nothing yet, or '' for none of them. */
  value: string | undefined
  choices: readonly Choice[]
  look: 'track' | 'rows' | 'rounds'
  none: string | undefined
  add: NewChoice | undefined
  testId: string | undefined
  typed: string
  onChoose: (value: string) => void
  onMade: (choice: Choice) => void
}) {
  let list!: HTMLDivElement
  const [find, setFind] = createSignal('')
  const [asking, setAsking] = createSignal(false)
  const findable = createMemo(() => props.choices.length > AT_A_GLANCE)
  const all = createMemo<readonly Choice[]>(() => [
    ...props.choices,
    ...(props.none === undefined ? [] : [{ value: '', label: props.none }]),
  ])
  const shown = createMemo(() => {
    const words = fold(find().trim())
    if (words === '') return all()
    return props.choices.filter((choice) => fold(choice.label).includes(words))
  })
  // Drawn by value: a page that makes its list anew must not have the button under the focus built again.
  const values = createMemo(() => shown().map((choice) => choice.value))
  /** The one Tab comes to: what is chosen, or the first. */
  const entry = () => values().find((value) => value === props.value) ?? values()[0]

  const options = () => [...list.querySelectorAll<HTMLElement>('[role="option"]')]
  let word = ''
  let wordEnds: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => {
    clearTimeout(wordEnds)
  })
  /** Goes to the next choice that starts with what is typed, or `fromTop` to the first. */
  const seek = (letter: string, fromTop = false) => {
    clearTimeout(wordEnds)
    word += fold(letter)
    wordEnds = setTimeout(() => {
      word = ''
    }, WORD_MS)
    const every = options()
    const at = every.indexOf(document.activeElement as HTMLElement)
    // The same letter again is the next one with it, as in a menu of the browser.
    const again = word === word[0]?.repeat(word.length)
    const wanted = again ? word[0]! : word
    const from = fromTop ? 0 : again ? at + 1 : Math.max(at, 0)
    const turned = [...every.slice(from), ...every.slice(0, from)]
    turned.find((option) => fold(option.textContent ?? '').startsWith(wanted))?.focus()
  }

  // As many rounds beside each other as fit with every word whole, four at most.
  const fit = () => {
    for (const across of ['4', '3', '2']) {
      list.style.setProperty('--across', across)
      if (list.scrollWidth <= list.clientWidth) return
    }
  }
  onMount(() => {
    if (props.look !== 'rounds') return
    createEffect(on(values, fit))
    if (typeof ResizeObserver === 'undefined') return
    let width = list.clientWidth
    const sizes = new ResizeObserver(() => {
      if (list.clientWidth === width) return
      width = list.clientWidth
      fit()
    })
    sizes.observe(list)
    onCleanup(() => {
      sizes.disconnect()
    })
  })

  onMount(() => {
    if (props.typed === '') return
    if (findable()) setFind(props.typed)
    else
      queueMicrotask(() => {
        seek(props.typed, true)
      })
  })

  const onKeyDown = (event: KeyboardEvent) => {
    const every = options()
    const at = every.indexOf(document.activeElement as HTMLElement)
    if (at < 0) return
    // How many stand beside each other: as many as share the first one's height on the page.
    const across = every.filter((option) => option.offsetTop === every[0]!.offsetTop).length
    const moves: Record<string, number> = {
      ArrowRight: at + 1,
      ArrowLeft: at - 1,
      ArrowDown: at + (props.look === 'track' ? 1 : across),
      ArrowUp: at - (props.look === 'track' ? 1 : across),
      Home: 0,
      End: every.length - 1,
    }
    const to = moves[event.key]
    if (to !== undefined) {
      event.preventDefault()
      every[Math.min(every.length - 1, Math.max(0, to))]?.focus()
      return
    }
    if (event.key.length !== 1 || event.key === ' ' || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    seek(event.key)
  }

  return (
    <div id={props.id} class={styles.choices} data-test-id={props.testId && `${props.testId}-list`}>
      <Show
        when={!asking()}
        fallback={
          <NewOne
            add={props.add!}
            onMade={props.onMade}
            onCancel={() => {
              setAsking(false)
              list.querySelector<HTMLElement>('[data-new]')?.focus()
            }}
          />
        }
      >
        <Show when={findable()}>
          <input
            type="search"
            class={`tc-bare ${styles.find}`}
            placeholder={LINE.find}
            aria-label={LINE.find}
            autocomplete="off"
            enterkeyhint="done"
            value={find()}
            onInput={(event) => setFind(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                options()[0]?.focus()
              } else if (event.key === 'Enter') {
                event.preventDefault()
                const first = shown()[0]
                if (first && find().trim() !== '') props.onChoose(first.value)
              }
            }}
          />
        </Show>
        <div
          ref={list}
          class={styles[props.look]}
          classList={{ 'tc-track': props.look === 'track' }}
        >
          <div
            role="listbox"
            class={styles.list}
            aria-labelledby={props.labelledBy}
            aria-orientation={props.look === 'track' ? 'horizontal' : undefined}
            onKeyDown={onKeyDown}
          >
            <For each={values()}>
              {(value) => {
                const choice = createMemo<Choice>(
                  (was) => shown().find((one) => one.value === value) ?? was,
                  { value, label: '' }
                )
                return (
                  <button
                    type="button"
                    role="option"
                    class={styles.choice}
                    classList={{
                      'tc-segment': props.look === 'track',
                      'tc-choice': props.look === 'track',
                      [styles.within]: choice().within === true && find().trim() === '',
                    }}
                    aria-selected={value === props.value}
                    tabindex={value === entry() ? 0 : -1}
                    data-value={value}
                    onClick={() => {
                      props.onChoose(value)
                    }}
                  >
                    <Show when={props.look === 'rounds'}>
                      <span class={styles.round} aria-hidden="true">
                        {choice().icon?.() ?? <LineIcon name="none" />}
                      </span>
                    </Show>
                    <span class={styles.word}>{choice().label}</span>
                    <Show when={props.look === 'rows'}>
                      <Show when={choice().figure}>
                        <span class={styles.figure}>{choice().figure}</span>
                      </Show>
                      <span class={styles.tick} aria-hidden="true">
                        <LineIcon name="check" size={14} />
                      </span>
                    </Show>
                  </button>
                )
              }}
            </For>
          </div>
          <Show when={props.add}>
            {(add) => (
              <button
                type="button"
                class={styles.choice}
                data-new=""
                data-test-id={add().testId}
                onClick={() => setAsking(true)}
              >
                <span class={styles.round} aria-hidden="true">
                  <LineIcon name="plus" />
                </span>
                <span class={styles.word}>{add().label ?? LINE.add}</span>
              </button>
            )}
          </Show>
        </div>
        <Show when={shown().length === 0}>
          <p class={styles.nothing}>{LINE.nothingFound}</p>
        </Show>
      </Show>
    </div>
  )
}

/** The name of a new one, in the place of the choices: no dialog over the dialog. */
function NewOne(props: { add: NewChoice; onMade: (choice: Choice) => void; onCancel: () => void }) {
  let field!: HTMLInputElement
  const errorId = `new-${createUniqueId()}`
  const [name, setName] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [refused, setRefused] = createSignal<string>()
  let here = true
  onCleanup(() => {
    here = false
  })
  onMount(() => {
    field.focus()
  })
  const make = async () => {
    const wanted = name().trim()
    if (busy()) return
    setBusy(true)
    setRefused(undefined)
    const answer = await props.add.make(wanted)
    // Gone back to the choices meanwhile: it is one of them now, and nothing was chosen.
    if (!here) return
    setBusy(false)
    if ('value' in answer) props.onMade({ value: answer.value, label: wanted })
    else {
      setRefused(answer.refused)
      field.focus()
    }
  }
  return (
    <div>
      <div class={styles.ask}>
        <input
          ref={field}
          type="text"
          class={`tc-bare ${line.field}`}
          placeholder={props.add.ask}
          aria-label={props.add.ask}
          aria-invalid={refused() === undefined ? undefined : 'true'}
          aria-describedby={refused() === undefined ? undefined : errorId}
          autocomplete="off"
          enterkeyhint="done"
          data-test-id={props.add.testId && `${props.add.testId}-name`}
          value={name()}
          onInput={(event) => {
            setName(event.currentTarget.value)
            setRefused(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.isComposing) {
              event.preventDefault()
              void make()
            } else if (event.key === 'Escape') {
              // Back to the choices, not out of them.
              event.preventDefault()
              event.stopPropagation()
              props.onCancel()
            }
          }}
        />
        <button
          type="button"
          class={line.act}
          aria-disabled={busy() || undefined}
          data-test-id={props.add.testId && `${props.add.testId}-save`}
          onClick={() => void make()}
        >
          {busy() ? LINE.adding : LINE.addIt}
        </button>
      </div>
      <Show when={refused()}>
        {(words) => (
          <p id={errorId} class={line.error} role="alert">
            <ErrorGlyph />
            <span>{words()}</span>
          </p>
        )}
      </Show>
    </div>
  )
}
